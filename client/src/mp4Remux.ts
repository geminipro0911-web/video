// Đóng gói lại MP4 phân mảnh (fragmented MP4) do MediaRecorder ghi thành
// MP4 thường mà thư viện ảnh và ứng dụng chia sẻ trên điện thoại đọc được.
//
// MediaRecorder ghi theo kiểu phát trực tiếp: moov ban đầu có bảng mẫu rỗng
// (stsz sample_count = 0) và thời lượng = 0, dữ liệu thật nằm trong các mảnh
// moof/mdat nối tiếp nhau. Trình duyệt phát được, nhưng thư viện ảnh đọc
// bảng mẫu/thời lượng trong moov nên hiện 0:00, và nhiều ứng dụng (WhatsApp,
// Zalo…) từ chối chia sẻ file như vậy. Chỉ vá trường duration trong header
// là chưa đủ vì bảng mẫu vẫn rỗng.
//
// Hàm này đọc mọi mảnh, dựng lại bảng mẫu đầy đủ cho từng track
// (stts/ctts/stss/stsc/stsz/stco), ghi thời lượng thật vào mvhd/tkhd/mdhd,
// đặt moov lên trước mdat (faststart) và giữ nguyên dữ liệu hình/tiếng từng
// byte — không mã hóa lại nên nhanh và không giảm chất lượng. Bất kỳ cấu trúc
// nào không hiểu chắc chắn đều trả về null để nơi gọi giữ cách vá duration cũ.

interface Box {
  type: string;
  /** Vị trí byte đầu tiên của box. */
  start: number;
  /** Vị trí bắt đầu nội dung (sau size + type). */
  contentStart: number;
  /** Vị trí kết thúc box (không gồm). */
  end: number;
}

interface Sample {
  /** Vị trí dữ liệu mẫu trong file gốc. */
  offset: number;
  size: number;
  duration: number;
  /** Độ lệch thời gian trình chiếu (composition offset), 0 nếu không có. */
  ctts: number;
  /** true/false nếu biết chắc, null nếu file không ghi cờ mẫu. */
  sync: boolean | null;
}

interface Chunk {
  trackId: number;
  /** Vị trí dữ liệu chunk trong file gốc (các mẫu trong chunk nằm liền nhau). */
  offset: number;
  size: number;
  sampleCount: number;
}

interface Track {
  id: number;
  tkhd: Box;
  mdhd: Box;
  hdlr: Box;
  /** Các box con của minf trừ stbl (vmhd/smhd, dinf…). */
  minfChildren: Box[];
  stsd: Box;
  mediaTimescale: number;
  samples: Sample[];
  chunks: Chunk[];
  /** Thời gian giải mã của mẫu đầu tiên theo tfdt của mảnh đầu. */
  firstDecodeTime: number;
  hasCtts: boolean;
}

function readBoxes(view: DataView, start: number, end: number): Box[] | null {
  const boxes: Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    const type = String.fromCharCode(
      view.getUint8(offset + 4),
      view.getUint8(offset + 5),
      view.getUint8(offset + 6),
      view.getUint8(offset + 7),
    );
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) return null;
      size = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) return null;
    boxes.push({
      type,
      start: offset,
      contentStart: offset + headerSize,
      end: offset + size,
    });
    offset += size;
  }
  return offset === end ? boxes : null;
}

function findBox(boxes: Box[] | null, type: string): Box | null {
  return boxes?.find((box) => box.type === type) ?? null;
}

/** Đọc timescale của mvhd/mdhd (version 0/1). */
function readTimescale(view: DataView, box: Box): number | null {
  const version = view.getUint8(box.contentStart);
  const offset = box.contentStart + (version === 1 ? 20 : 12);
  if (offset + 4 > box.end) return null;
  const timescale = view.getUint32(offset);
  return timescale > 0 ? timescale : null;
}

/** Ghi duration vào bản sao của mvhd/mdhd. */
function patchTimescaleDuration(
  bytes: Uint8Array,
  box: Box,
  duration: number,
): Uint8Array {
  const copy = bytes.slice(box.start, box.end);
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const contentStart = box.contentStart - box.start;
  const version = view.getUint8(contentStart);
  if (version === 1) {
    view.setBigUint64(contentStart + 24, BigInt(Math.round(duration)));
  } else {
    view.setUint32(contentStart + 16, Math.round(duration));
  }
  return copy;
}

/** Ghi duration (theo timescale của phim) vào bản sao của tkhd. */
function patchTkhdDuration(
  bytes: Uint8Array,
  box: Box,
  duration: number,
): Uint8Array {
  const copy = bytes.slice(box.start, box.end);
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const contentStart = box.contentStart - box.start;
  const version = view.getUint8(contentStart);
  if (version === 1) {
    view.setBigUint64(contentStart + 28, BigInt(Math.round(duration)));
  } else {
    view.setUint32(contentStart + 20, Math.round(duration));
  }
  return copy;
}

// --- Ghi box ---------------------------------------------------------------

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value >>> 0);
  return bytes;
}

function u64(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(Math.round(value)));
  return bytes;
}

function makeBox(type: string, content: Uint8Array): Uint8Array {
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  view.setUint32(0, content.length + 8);
  for (let i = 0; i < 4; i += 1) header[4 + i] = type.charCodeAt(i);
  return concatBytes([header, content]);
}

function makeFullBox(
  type: string,
  version: number,
  flags: number,
  content: Uint8Array,
): Uint8Array {
  const versionFlags = new Uint8Array(4);
  versionFlags[0] = version;
  versionFlags[1] = (flags >> 16) & 0xff;
  versionFlags[2] = (flags >> 8) & 0xff;
  versionFlags[3] = flags & 0xff;
  return makeBox(type, concatBytes([versionFlags, content]));
}

/** Bảng run-length (số lượng, giá trị) cho stts/ctts. */
function runLengthTable(values: number[]): Array<[number, number]> {
  const table: Array<[number, number]> = [];
  for (const value of values) {
    const last = table[table.length - 1];
    if (last && last[1] === value) last[0] += 1;
    else table.push([1, value]);
  }
  return table;
}


/** Kiểm tra một box có chứa chuỗi ASCII cho trước trong 64 byte đầu không. */
function boxHeadIncludes(bytes: Uint8Array, box: Box, needle: string): boolean {
  const end = Math.min(box.end, box.contentStart + 64);
  outer: for (let i = box.contentStart; i + needle.length <= end; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

// --- Đọc mảnh (fragment) ---------------------------------------------------

interface TrexDefaults {
  duration: number;
  size: number;
  flags: number;
}

/**
 * Đọc một traf và bổ sung mẫu/chunk vào track tương ứng.
 * `implicitBase` là vị trí dữ liệu suy ra khi tfhd không ghi base offset và
 * không bật default-base-is-moof (cuối dữ liệu của traf trước trong cùng
 * moof, hoặc đầu moof với traf đầu tiên). Trả về cuối dữ liệu của traf này,
 * hoặc null nếu cấu trúc không chắc chắn.
 */
function readTraf(
  view: DataView,
  bytes: Uint8Array,
  traf: Box,
  moofStart: number,
  implicitBase: number,
  tracks: Map<number, Track>,
  trexDefaults: Map<number, TrexDefaults>,
): number | null {
  const children = readBoxes(view, traf.contentStart, traf.end);
  const tfhd = findBox(children, "tfhd");
  if (!children || !tfhd) return null;
  const tfhdVersion = view.getUint8(tfhd.contentStart);
  if (tfhdVersion !== 0) return null;
  const tfhdFlags =
    (view.getUint8(tfhd.contentStart + 1) << 16) |
    (view.getUint8(tfhd.contentStart + 2) << 8) |
    view.getUint8(tfhd.contentStart + 3);
  let cursor = tfhd.contentStart + 4;
  if (cursor + 4 > tfhd.end) return null;
  const trackId = view.getUint32(cursor);
  cursor += 4;
  const track = tracks.get(trackId);
  if (!track) return null;
  const trex = trexDefaults.get(trackId);
  let baseDataOffset: number | null = null;
  let defaultDuration = trex?.duration ?? 0;
  let defaultSize = trex?.size ?? 0;
  let defaultFlags = trex?.flags ?? 0;
  if (tfhdFlags & 0x000001) {
    if (cursor + 8 > tfhd.end) return null;
    baseDataOffset = Number(view.getBigUint64(cursor));
    cursor += 8;
  }
  if (tfhdFlags & 0x000002) {
    if (cursor + 4 > tfhd.end) return null;
    // Chỉ hỗ trợ một mô tả mẫu duy nhất (điều MediaRecorder luôn ghi).
    if (view.getUint32(cursor) !== 1) return null;
    cursor += 4;
  }
  if (tfhdFlags & 0x000008) {
    if (cursor + 4 > tfhd.end) return null;
    defaultDuration = view.getUint32(cursor);
    cursor += 4;
  }
  if (tfhdFlags & 0x000010) {
    if (cursor + 4 > tfhd.end) return null;
    defaultSize = view.getUint32(cursor);
    cursor += 4;
  }
  if (tfhdFlags & 0x000020) {
    if (cursor + 4 > tfhd.end) return null;
    defaultFlags = view.getUint32(cursor);
    cursor += 4;
  }
  const base =
    baseDataOffset ??
    (tfhdFlags & 0x020000 ? moofStart : implicitBase);

  const tfdt = findBox(children, "tfdt");
  if (tfdt && track.samples.length === 0) {
    const version = view.getUint8(tfdt.contentStart);
    if (version === 1 && tfdt.contentStart + 12 <= tfdt.end) {
      track.firstDecodeTime = Number(
        view.getBigUint64(tfdt.contentStart + 4),
      );
    } else if (version === 0 && tfdt.contentStart + 8 <= tfdt.end) {
      track.firstDecodeTime = view.getUint32(tfdt.contentStart + 4);
    }
  }

  let dataCursor = base;
  let dataEnd = base;
  for (const child of children) {
    if (child.type !== "trun") continue;
    const version = view.getUint8(child.contentStart);
    const flags =
      (view.getUint8(child.contentStart + 1) << 16) |
      (view.getUint8(child.contentStart + 2) << 8) |
      view.getUint8(child.contentStart + 3);
    let pos = child.contentStart + 4;
    if (pos + 4 > child.end) return null;
    const sampleCount = view.getUint32(pos);
    pos += 4;
    if (flags & 0x000001) {
      if (pos + 4 > child.end) return null;
      dataCursor = base + view.getInt32(pos);
      pos += 4;
    }
    let firstSampleFlags: number | null = null;
    if (flags & 0x000004) {
      if (pos + 4 > child.end) return null;
      firstSampleFlags = view.getUint32(pos);
      pos += 4;
    }
    const chunkStart = dataCursor;
    let chunkSize = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      let duration = defaultDuration;
      let size = defaultSize;
      let sampleFlags = i === 0 && firstSampleFlags !== null
        ? firstSampleFlags
        : defaultFlags;
      let ctts = 0;
      if (flags & 0x000100) {
        if (pos + 4 > child.end) return null;
        duration = view.getUint32(pos);
        pos += 4;
      }
      if (flags & 0x000200) {
        if (pos + 4 > child.end) return null;
        size = view.getUint32(pos);
        pos += 4;
      }
      if (flags & 0x000400) {
        if (pos + 4 > child.end) return null;
        sampleFlags = view.getUint32(pos);
        pos += 4;
      }
      if (flags & 0x000800) {
        if (pos + 4 > child.end) return null;
        ctts = version === 1 ? view.getInt32(pos) : view.getUint32(pos);
        pos += 4;
        if (ctts !== 0) track.hasCtts = true;
      }
      if (duration <= 0 || size <= 0) return null;
      if (dataCursor + size > bytes.length) return null;
      // Cờ mẫu ISO: bit 16 = không phải khung khóa, bit 24-25 =
      // sample_depends_on (1 = phụ thuộc mẫu khác, 2 = độc lập).
      const sync =
        sampleFlags === 0
          ? null
          : (sampleFlags & 0x00010000) === 0 &&
            ((sampleFlags >> 24) & 0x3) !== 1;
      track.samples.push({
        offset: dataCursor,
        size,
        duration,
        ctts,
        sync,
      });
      dataCursor += size;
      chunkSize += size;
    }
    if (sampleCount > 0) {
      track.chunks.push({
        trackId,
        offset: chunkStart,
        size: chunkSize,
        sampleCount,
      });
      dataEnd = Math.max(dataEnd, dataCursor);
    }
  }
  return dataEnd;
}

// --- Dựng moov mới ---------------------------------------------------------

interface TrackTiming {
  /** Tổng thời lượng giải mã (timescale của track). */
  decodeDuration: number;
  /** Thời gian trình chiếu sớm nhất, tương đối so với mẫu đầu giải mã. */
  minPts: number;
  /** Thời gian trình chiếu muộn nhất (kết thúc), tương đối như trên. */
  maxPtsEnd: number;
}

function trackTiming(track: Track): TrackTiming {
  let dts = 0;
  let minPts = Number.POSITIVE_INFINITY;
  let maxPtsEnd = 0;
  for (const sample of track.samples) {
    const pts = dts + sample.ctts;
    minPts = Math.min(minPts, pts);
    maxPtsEnd = Math.max(maxPtsEnd, pts + sample.duration);
    dts += sample.duration;
  }
  return {
    decodeDuration: dts,
    minPts: Number.isFinite(minPts) ? minPts : 0,
    maxPtsEnd,
  };
}

function buildStbl(
  bytes: Uint8Array,
  track: Track,
  chunkOffsets: Map<Chunk, number>,
  useCo64: boolean,
): Uint8Array {
  const parts: Uint8Array[] = [bytes.slice(track.stsd.start, track.stsd.end)];

  const sttsEntries = runLengthTable(track.samples.map((s) => s.duration));
  parts.push(
    makeFullBox(
      "stts",
      0,
      0,
      concatBytes([
        u32(sttsEntries.length),
        ...sttsEntries.flatMap(([count, delta]) => [u32(count), u32(delta)]),
      ]),
    ),
  );

  if (track.hasCtts) {
    const cttsValues = track.samples.map((s) => s.ctts);
    const version = cttsValues.some((value) => value < 0) ? 1 : 0;
    const cttsEntries = runLengthTable(cttsValues);
    parts.push(
      makeFullBox(
        "ctts",
        version,
        0,
        concatBytes([
          u32(cttsEntries.length),
          ...cttsEntries.flatMap(([count, offset]) => [
            u32(count),
            u32(offset),
          ]),
        ]),
      ),
    );
  }

  const syncIndexes: number[] = [];
  let knownSync = 0;
  track.samples.forEach((sample, index) => {
    if (sample.sync !== null) knownSync += 1;
    if (sample.sync === true) syncIndexes.push(index + 1);
  });
  // Chỉ ghi stss khi biết chắc cờ của mọi mẫu và không phải mẫu nào cũng là
  // khung khóa (track tiếng thì bỏ qua, mọi mẫu đều độc lập).
  if (
    knownSync === track.samples.length &&
    syncIndexes.length > 0 &&
    syncIndexes.length < track.samples.length
  ) {
    parts.push(
      makeFullBox(
        "stss",
        0,
        0,
        concatBytes([u32(syncIndexes.length), ...syncIndexes.map(u32)]),
      ),
    );
  }

  const stscEntries: Array<[number, number]> = [];
  track.chunks.forEach((chunk, index) => {
    const last = stscEntries[stscEntries.length - 1];
    if (!last || last[1] !== chunk.sampleCount) {
      stscEntries.push([index + 1, chunk.sampleCount]);
    }
  });
  parts.push(
    makeFullBox(
      "stsc",
      0,
      0,
      concatBytes([
        u32(stscEntries.length),
        ...stscEntries.flatMap(([firstChunk, perChunk]) => [
          u32(firstChunk),
          u32(perChunk),
          u32(1),
        ]),
      ]),
    ),
  );

  parts.push(
    makeFullBox(
      "stsz",
      0,
      0,
      concatBytes([
        u32(0),
        u32(track.samples.length),
        ...track.samples.map((sample) => u32(sample.size)),
      ]),
    ),
  );

  parts.push(
    makeFullBox(
      useCo64 ? "co64" : "stco",
      0,
      0,
      concatBytes([
        u32(track.chunks.length),
        ...track.chunks.map((chunk) => {
          const offset = chunkOffsets.get(chunk) ?? 0;
          return useCo64 ? u64(offset) : u32(offset);
        }),
      ]),
    ),
  );

  return makeBox("stbl", concatBytes(parts));
}

/**
 * Đóng gói lại MP4 phân mảnh thành MP4 thường. Trả về null khi file không
 * phải MP4 phân mảnh hoặc cấu trúc không đủ chắc chắn để dựng lại.
 */
export function remuxFragmentedMp4(
  bytes: Uint8Array,
): Uint8Array | null {
  try {
    return remux(bytes);
  } catch {
    return null;
  }
}

function remux(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const topLevel = readBoxes(view, 0, bytes.length);
  if (!topLevel) return null;
  const moov = findBox(topLevel, "moov");
  const moofs = topLevel.filter((box) => box.type === "moof");
  if (!moov || moofs.length === 0) return null;
  // moov phải nằm trước các mảnh (đúng dạng MediaRecorder ghi).
  if (moov.start > (moofs[0]?.start ?? 0)) return null;

  const moovChildren = readBoxes(view, moov.contentStart, moov.end);
  const mvhd = findBox(moovChildren, "mvhd");
  if (!moovChildren || !mvhd) return null;
  const movieTimescale = readTimescale(view, mvhd);
  if (!movieTimescale) return null;

  // Mặc định mẫu theo track từ mvex/trex.
  const trexDefaults = new Map<number, TrexDefaults>();
  const mvex = findBox(moovChildren, "mvex");
  if (mvex) {
    const mvexChildren = readBoxes(view, mvex.contentStart, mvex.end);
    for (const child of mvexChildren ?? []) {
      if (child.type !== "trex" || child.contentStart + 20 > child.end) {
        continue;
      }
      trexDefaults.set(view.getUint32(child.contentStart + 4), {
        duration: view.getUint32(child.contentStart + 12),
        size: view.getUint32(child.contentStart + 16),
        flags:
          child.contentStart + 24 <= child.end
            ? view.getUint32(child.contentStart + 20)
            : 0,
      });
    }
  }

  const tracks = new Map<number, Track>();
  const trackOrder: Track[] = [];
  for (const child of moovChildren) {
    if (child.type !== "trak") continue;
    const trakChildren = readBoxes(view, child.contentStart, child.end);
    const tkhd = findBox(trakChildren, "tkhd");
    const mdia = findBox(trakChildren, "mdia");
    if (!trakChildren || !tkhd || !mdia) return null;
    const tkhdVersion = view.getUint8(tkhd.contentStart);
    const trackIdOffset = tkhd.contentStart + (tkhdVersion === 1 ? 20 : 12);
    if (trackIdOffset + 4 > tkhd.end) return null;
    const trackId = view.getUint32(trackIdOffset);
    const mdiaChildren = readBoxes(view, mdia.contentStart, mdia.end);
    const mdhd = findBox(mdiaChildren, "mdhd");
    const hdlr = findBox(mdiaChildren, "hdlr");
    const minf = findBox(mdiaChildren, "minf");
    if (!mdiaChildren || !mdhd || !hdlr || !minf) return null;
    const mediaTimescale = readTimescale(view, mdhd);
    if (!mediaTimescale) return null;
    const minfChildren = readBoxes(view, minf.contentStart, minf.end);
    const stbl = findBox(minfChildren, "stbl");
    if (!minfChildren || !stbl) return null;
    const stblChildren = readBoxes(view, stbl.contentStart, stbl.end);
    const stsd = findBox(stblChildren, "stsd");
    if (!stsd) return null;
    // Track mã hóa (encv/enca) không dựng lại được bằng cách này.
    if (boxHeadIncludes(bytes, stsd, "encv") || boxHeadIncludes(bytes, stsd, "enca")) {
      return null;
    }
    const track: Track = {
      id: trackId,
      tkhd,
      mdhd,
      hdlr,
      minfChildren: minfChildren.filter((box) => box.type !== "stbl"),
      stsd,
      mediaTimescale,
      samples: [],
      chunks: [],
      firstDecodeTime: 0,
      hasCtts: false,
    };
    tracks.set(trackId, track);
    trackOrder.push(track);
  }
  if (trackOrder.length === 0) return null;

  for (const moof of moofs) {
    const moofChildren = readBoxes(view, moof.contentStart, moof.end);
    if (!moofChildren) return null;
    let implicitBase = moof.start;
    for (const child of moofChildren) {
      if (child.type !== "traf") continue;
      const dataEnd = readTraf(
        view,
        bytes,
        child,
        moof.start,
        implicitBase,
        tracks,
        trexDefaults,
      );
      if (dataEnd === null) return null;
      implicitBase = dataEnd;
    }
  }

  // Track không có mẫu nào (ví dụ track tiếng rỗng) bị loại bỏ; không còn
  // track nào có dữ liệu thì không đóng gói lại được.
  const activeTracks = trackOrder.filter((track) => track.samples.length > 0);
  if (activeTracks.length === 0) return null;

  // Mốc trình chiếu chung để giữ đồng bộ hình/tiếng giữa các track.
  const timings = new Map<Track, TrackTiming>();
  let globalStartSeconds = Number.POSITIVE_INFINITY;
  for (const track of activeTracks) {
    const timing = trackTiming(track);
    timings.set(track, timing);
    const startSeconds =
      (track.firstDecodeTime + timing.minPts) / track.mediaTimescale;
    globalStartSeconds = Math.min(globalStartSeconds, startSeconds);
  }
  if (!Number.isFinite(globalStartSeconds)) globalStartSeconds = 0;

  // Chunk giữ thứ tự như trong file gốc để hình/tiếng vẫn xen kẽ.
  const allChunks = activeTracks
    .flatMap((track) => track.chunks)
    .sort((a, b) => a.offset - b.offset);
  const totalDataSize = allChunks.reduce((sum, chunk) => sum + chunk.size, 0);

  // ftyp chuẩn cho MP4 thường (bỏ các brand phân mảnh iso5/iso6 nếu có).
  const codecBrands: string[] = [];
  for (const track of activeTracks) {
    if (boxHeadIncludes(bytes, track.stsd, "avc1") && !codecBrands.includes("avc1")) {
      codecBrands.push("avc1");
    }
    if (boxHeadIncludes(bytes, track.stsd, "hvc1") && !codecBrands.includes("hvc1")) {
      codecBrands.push("hvc1");
    }
  }
  const brands = ["isom", "iso2", ...codecBrands, "mp41"];
  const ftypContent = new Uint8Array(8 + brands.length * 4);
  const ftypView = new DataView(ftypContent.buffer);
  ftypContent.set([0x69, 0x73, 0x6f, 0x6d], 0); // isom
  ftypView.setUint32(4, 0x200);
  brands.forEach((brand, index) => {
    for (let i = 0; i < 4; i += 1) {
      ftypContent[8 + index * 4 + i] = brand.charCodeAt(i);
    }
  });
  const ftyp = makeBox("ftyp", ftypContent);

  const buildMoov = (
    chunkOffsets: Map<Chunk, number>,
    useCo64: boolean,
  ): Uint8Array => {
    let movieDuration = 0;
    const trakBoxes: Uint8Array[] = [];
    for (const track of activeTracks) {
      const timing = timings.get(track) ?? trackTiming(track);
      const startSeconds =
        (track.firstDecodeTime + timing.minPts) / track.mediaTimescale;
      const delaySeconds = Math.max(0, startSeconds - globalStartSeconds);
      const presentationSeconds =
        (timing.maxPtsEnd - timing.minPts) / track.mediaTimescale;
      const delayMovie = Math.round(delaySeconds * movieTimescale);
      const segmentMovie = Math.round(presentationSeconds * movieTimescale);
      const trackDurationMovie = delayMovie + segmentMovie;
      movieDuration = Math.max(movieDuration, trackDurationMovie);

      const parts: Uint8Array[] = [
        patchTkhdDuration(bytes, track.tkhd, trackDurationMovie),
      ];
      if (delayMovie > 0 || timing.minPts !== 0) {
        // elst: đoạn trống đầu (nếu track bắt đầu muộn hơn track khác) rồi
        // đoạn trình chiếu bắt đầu từ mẫu có pts sớm nhất.
        const entries: Uint8Array[] = [];
        if (delayMovie > 0) {
          entries.push(
            concatBytes([u32(delayMovie), u32(-1), u32(0x00010000)]),
          );
        }
        entries.push(
          concatBytes([
            u32(segmentMovie),
            u32(timing.minPts),
            u32(0x00010000),
          ]),
        );
        parts.push(
          makeBox(
            "edts",
            makeFullBox(
              "elst",
              0,
              0,
              concatBytes([u32(entries.length), ...entries]),
            ),
          ),
        );
      }
      const minf = makeBox(
        "minf",
        concatBytes([
          ...track.minfChildren.map((box) => bytes.slice(box.start, box.end)),
          buildStbl(bytes, track, chunkOffsets, useCo64),
        ]),
      );
      const mdia = makeBox(
        "mdia",
        concatBytes([
          patchTimescaleDuration(bytes, track.mdhd, timing.decodeDuration),
          bytes.slice(track.hdlr.start, track.hdlr.end),
          minf,
        ]),
      );
      parts.push(mdia);
      trakBoxes.push(makeBox("trak", concatBytes(parts)));
    }
    return makeBox(
      "moov",
      concatBytes([
        patchTimescaleDuration(bytes, mvhd, movieDuration),
        ...trakBoxes,
      ]),
    );
  };

  // Hai lượt: lượt đầu đo kích thước moov (offset tạm 0, cùng độ dài), lượt
  // sau ghi offset chunk thật. stco 32-bit đủ cho file dưới 4GB.
  const useCo64 = totalDataSize > 0xf0000000;
  const placeholderOffsets = new Map<Chunk, number>(
    allChunks.map((chunk) => [chunk, 0]),
  );
  const moovSize = buildMoov(placeholderOffsets, useCo64).length;
  const mdatHeaderSize = totalDataSize + 8 > 0xffffffff ? 16 : 8;
  let dataCursor = ftyp.length + moovSize + mdatHeaderSize;
  const chunkOffsets = new Map<Chunk, number>();
  for (const chunk of allChunks) {
    chunkOffsets.set(chunk, dataCursor);
    dataCursor += chunk.size;
  }
  const moovBytes = buildMoov(chunkOffsets, useCo64);

  const mdatHeader = new Uint8Array(mdatHeaderSize);
  const mdatView = new DataView(mdatHeader.buffer);
  if (mdatHeaderSize === 16) {
    mdatView.setUint32(0, 1);
    mdatHeader.set([0x6d, 0x64, 0x61, 0x74], 4); // mdat
    mdatView.setBigUint64(8, BigInt(totalDataSize + 16));
  } else {
    mdatView.setUint32(0, totalDataSize + 8);
    mdatHeader.set([0x6d, 0x64, 0x61, 0x74], 4);
  }

  return concatBytes([
    ftyp,
    moovBytes,
    mdatHeader,
    ...allChunks.map((chunk) =>
      bytes.slice(chunk.offset, chunk.offset + chunk.size),
    ),
  ]);
}
