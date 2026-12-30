// Vá thời lượng cho file video ghép bằng MediaRecorder.
//
// MediaRecorder ghi file theo kiểu phát trực tiếp (streaming): lúc bắt đầu
// ghi nó chưa biết video dài bao nhiêu nên để trống thời lượng trong siêu
// dữ liệu — MP4 phân mảnh (fragmented) có mvhd/tkhd/mdhd duration = 0, WebM
// không có phần tử Duration trong Info. Nội dung vẫn đầy đủ nên ấn phát vẫn
// xem được, nhưng thư viện ảnh/trình phát trên điện thoại đọc siêu dữ liệu
// trước nên hiện 0:00 và thanh tua không dùng được.
//
// Chương trình biết chính xác độ dài lượt ghi nên sau khi ghép xong, ghi
// thời lượng thật vào đúng các trường đó: MP4 sửa tại chỗ (không đổi kích
// thước file), WebM chèn phần tử Duration vào Info rồi tính lại vị trí
// trong SeekHead/Cues. Mọi lỗi phân tích đều trả về file gốc nguyên vẹn —
// vá hỏng thì thà giữ file cũ còn xem được.
//
// Riêng MP4 còn một vấn đề sâu hơn thời lượng: MediaRecorder ghi MP4 phân
// mảnh với bảng mẫu rỗng, nên dù header đã có duration, thư viện ảnh vẫn
// hiện 0:00 và ứng dụng chia sẻ vẫn từ chối file. Vì vậy MP4 được đóng gói
// lại thành MP4 thường trước (xem mp4Remux.ts); chỉ khi không đóng gói lại
// được mới quay về vá duration tại chỗ ở dưới.

import { remuxFragmentedMp4 } from "./mp4Remux";

/**
 * Trả về bản sao của `blob` đã ghi thời lượng `durationSeconds` vào siêu
 * dữ liệu, hoặc chính `blob` gốc nếu định dạng không cần/không vá được.
 */
export async function fixRecordedDuration(
  blob: Blob,
  extension: string,
  durationSeconds: number,
): Promise<Blob> {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return blob;
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (extension === "mp4") {
      // Kiểu MIME luôn rút gọn thành video/mp4 (bỏ tham số codecs của
      // MediaRecorder): bảng chia sẻ và thư viện ảnh trên điện thoại nhận
      // diện file theo kiểu gọn này, kiểu kèm codecs dễ bị từ chối.
      const remuxed = remuxFragmentedMp4(bytes);
      if (remuxed) return new Blob([remuxed], { type: "video/mp4" });
      return patchMp4Duration(bytes, durationSeconds)
        ? new Blob([bytes], { type: "video/mp4" })
        : new Blob([bytes], { type: "video/mp4" });
    }
    if (extension === "webm") {
      const patched = patchWebmDuration(bytes, durationSeconds);
      return patched
        ? new Blob([patched], { type: "video/webm" })
        : new Blob([bytes], { type: "video/webm" });
    }
    return blob;
  } catch {
    return blob;
  }
}

// ---------------------------------------------------------------------------
// MP4: sửa tại chỗ các trường duration trong mvhd/tkhd/mdhd/mehd/elst.
// ---------------------------------------------------------------------------

interface Mp4Box {
  type: string;
  /** Vị trí bắt đầu phần nội dung (sau size + type). */
  contentStart: number;
  /** Vị trí kết thúc box (không gồm). */
  end: number;
}

function readMp4Boxes(
  view: DataView,
  start: number,
  end: number,
): Mp4Box[] | null {
  const boxes: Mp4Box[] = [];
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
      // Kích thước 64-bit nằm ngay sau type.
      if (offset + 16 > end) return null;
      size = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      // Box kéo dài tới cuối file (thường là mdat cuối).
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) return null;
    boxes.push({ type, contentStart: offset + headerSize, end: offset + size });
    offset += size;
  }
  return offset === end ? boxes : null;
}

/**
 * Đọc/ghi cặp (timescale, duration) của mvhd/mdhd: version 0 dùng số
 * 32-bit, version 1 dùng mốc thời gian 64-bit nên các trường lùi lại.
 * Trả về true nếu đã sửa.
 */
function patchTimescaleDuration(
  view: DataView,
  box: Mp4Box,
  durationSeconds: number,
): { timescale: number; changed: boolean } | null {
  const version = view.getUint8(box.contentStart);
  const timescaleOffset = box.contentStart + (version === 1 ? 20 : 12);
  const durationOffset = box.contentStart + (version === 1 ? 24 : 16);
  const durationSize = version === 1 ? 8 : 4;
  if (durationOffset + durationSize > box.end) return null;
  const timescale = view.getUint32(timescaleOffset);
  if (timescale === 0) return null;
  const current =
    version === 1
      ? Number(view.getBigUint64(durationOffset))
      : view.getUint32(durationOffset);
  // Chỉ sửa khi thời lượng đang trống/sai rõ rệt (file MediaRecorder để 0);
  // file đã có thời lượng đúng thì giữ nguyên của bộ ghi.
  if (current / timescale >= durationSeconds * 0.5) {
    return { timescale, changed: false };
  }
  const value = Math.round(durationSeconds * timescale);
  if (version === 1) view.setBigUint64(durationOffset, BigInt(value));
  else view.setUint32(durationOffset, value);
  return { timescale, changed: true };
}

/** tkhd/elst/mehd dùng timescale của phim (mvhd) chứ không có timescale riêng. */
function patchMovieDurationField(
  view: DataView,
  offset: number,
  size: 4 | 8,
  movieTimescale: number,
  durationSeconds: number,
): boolean {
  const current =
    size === 8 ? Number(view.getBigUint64(offset)) : view.getUint32(offset);
  if (current / movieTimescale >= durationSeconds * 0.5) return false;
  const value = Math.round(durationSeconds * movieTimescale);
  if (size === 8) view.setBigUint64(offset, BigInt(value));
  else view.setUint32(offset, value);
  return true;
}

function patchMp4Duration(
  bytes: Uint8Array,
  durationSeconds: number,
): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const topLevel = readMp4Boxes(view, 0, bytes.length);
  const moov = topLevel?.find((box) => box.type === "moov");
  if (!moov) return false;
  const moovChildren = readMp4Boxes(view, moov.contentStart, moov.end);
  if (!moovChildren) return false;

  let changed = false;
  let movieTimescale = 0;
  const mvhd = moovChildren.find((box) => box.type === "mvhd");
  if (mvhd) {
    const result = patchTimescaleDuration(view, mvhd, durationSeconds);
    if (result) {
      movieTimescale = result.timescale;
      changed = changed || result.changed;
    }
  }
  if (movieTimescale === 0) return changed;

  for (const child of moovChildren) {
    if (child.type === "mvex") {
      const mvexChildren = readMp4Boxes(view, child.contentStart, child.end);
      const mehd = mvexChildren?.find((box) => box.type === "mehd");
      if (mehd) {
        const version = view.getUint8(mehd.contentStart);
        const size = version === 1 ? 8 : 4;
        if (mehd.contentStart + 4 + size <= mehd.end) {
          changed =
            patchMovieDurationField(
              view,
              mehd.contentStart + 4,
              size,
              movieTimescale,
              durationSeconds,
            ) || changed;
        }
      }
    }
    if (child.type !== "trak") continue;
    const trakChildren = readMp4Boxes(view, child.contentStart, child.end);
    if (!trakChildren) continue;
    for (const trakChild of trakChildren) {
      if (trakChild.type === "tkhd") {
        const version = view.getUint8(trakChild.contentStart);
        const offset = trakChild.contentStart + (version === 1 ? 28 : 20);
        const size = version === 1 ? 8 : 4;
        if (offset + size <= trakChild.end) {
          changed =
            patchMovieDurationField(
              view,
              offset,
              size,
              movieTimescale,
              durationSeconds,
            ) || changed;
        }
      } else if (trakChild.type === "mdia") {
        const mdiaChildren = readMp4Boxes(
          view,
          trakChild.contentStart,
          trakChild.end,
        );
        const mdhd = mdiaChildren?.find((box) => box.type === "mdhd");
        if (mdhd) {
          const result = patchTimescaleDuration(view, mdhd, durationSeconds);
          changed = changed || (result?.changed ?? false);
        }
      } else if (trakChild.type === "edts") {
        const edtsChildren = readMp4Boxes(
          view,
          trakChild.contentStart,
          trakChild.end,
        );
        const elst = edtsChildren?.find((box) => box.type === "elst");
        if (!elst) continue;
        const version = view.getUint8(elst.contentStart);
        const entryCount = view.getUint32(elst.contentStart + 4);
        const entrySize = version === 1 ? 20 : 12;
        const size = version === 1 ? 8 : 4;
        for (let i = 0; i < entryCount; i += 1) {
          const offset = elst.contentStart + 8 + i * entrySize;
          if (offset + size > elst.end) break;
          changed =
            patchMovieDurationField(
              view,
              offset,
              size,
              movieTimescale,
              durationSeconds,
            ) || changed;
        }
      }
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// WebM (EBML): ghi phần tử Duration vào Info.
// ---------------------------------------------------------------------------

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_SEEK_HEAD = 0x114d9b74;
const ID_INFO = 0x1549a966;
const ID_CLUSTER = 0x1f43b675;
const ID_CUES = 0x1c53bb6b;
const ID_CRC = 0xbf;
const ID_TIMESTAMP_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;
const ID_SEEK = 0x4dbb;
const ID_SEEK_ID = 0x53ab;
const ID_SEEK_POSITION = 0x53ac;
const ID_CUE_POINT = 0xbb;
const ID_CUE_TRACK_POSITIONS = 0xb7;
const ID_CUE_CLUSTER_POSITION = 0xf1;

interface EbmlElement {
  id: number;
  /** Vị trí byte đầu tiên của ID. */
  start: number;
  /** Vị trí bắt đầu nội dung (sau ID + size). */
  contentStart: number;
  /** Vị trí kết thúc nội dung; bằng cuối vùng chứa nếu size không xác định. */
  contentEnd: number;
  /** Size ghi là "không xác định" (toàn bit 1) như file ghi trực tiếp. */
  unknownSize: boolean;
}

/** Độ dài của một số nguyên EBML (ID hoặc size) từ byte đầu tiên. */
function ebmlVintLength(firstByte: number): number {
  if (firstByte === 0) return 0;
  let length = 1;
  let mask = 0x80;
  while ((firstByte & mask) === 0) {
    length += 1;
    mask >>= 1;
  }
  return length;
}

function readEbmlElement(
  bytes: Uint8Array,
  offset: number,
  end: number,
): EbmlElement | null {
  if (offset >= end) return null;
  const idLength = ebmlVintLength(bytes[offset] ?? 0);
  if (idLength === 0 || idLength > 4 || offset + idLength > end) return null;
  let id = 0;
  for (let i = 0; i < idLength; i += 1) id = id * 256 + (bytes[offset + i] ?? 0);
  const sizeOffset = offset + idLength;
  if (sizeOffset >= end) return null;
  const sizeLength = ebmlVintLength(bytes[sizeOffset] ?? 0);
  if (sizeLength === 0 || sizeLength > 8 || sizeOffset + sizeLength > end) {
    return null;
  }
  // Giá trị size bỏ bit đánh dấu độ dài; toàn bit dữ liệu bằng 1 nghĩa là
  // không xác định (phần tử kéo dài tới cuối vùng chứa).
  let size = (bytes[sizeOffset] ?? 0) & (0xff >> sizeLength);
  let unknownSize = size === (1 << (8 - sizeLength)) - 1;
  for (let i = 1; i < sizeLength; i += 1) {
    const byte = bytes[sizeOffset + i] ?? 0;
    size = size * 256 + byte;
    unknownSize = unknownSize && byte === 0xff;
  }
  const contentStart = sizeOffset + sizeLength;
  if (!unknownSize && contentStart + size > end) return null;
  return {
    id,
    start: offset,
    contentStart,
    contentEnd: unknownSize ? end : contentStart + size,
    unknownSize,
  };
}

/**
 * Liệt kê các phần tử con trực tiếp trong [start, end). Trả về null nếu cấu
 * trúc không phân tích được chắc chắn (kể cả phần tử size không xác định
 * nằm giữa chừng mà không tìm được phần tử tiếp theo một cách đáng tin).
 */
function readEbmlChildren(
  bytes: Uint8Array,
  start: number,
  end: number,
): EbmlElement[] | null {
  const children: EbmlElement[] = [];
  let offset = start;
  while (offset < end) {
    const element = readEbmlElement(bytes, offset, end);
    if (!element) return null;
    if (element.unknownSize && element.contentEnd < end) return null;
    if (element.unknownSize) {
      // Phần tử cuối kéo dài tới hết vùng chứa — nhưng với Cluster ghi trực
      // tiếp, phía sau còn có thể là Cues. Quét tìm Cues/Cluster tiếp theo
      // và chỉ chấp nhận khi phần còn lại phân tích trọn vẹn tới cuối.
      const split = findNextSegmentChild(bytes, element.contentStart, end);
      if (split !== null) {
        const rest = readEbmlChildren(bytes, split, end);
        if (rest && rest.length > 0) {
          children.push({ ...element, contentEnd: split });
          children.push(...rest);
          return children;
        }
      }
      children.push(element);
      return children;
    }
    children.push(element);
    offset = element.contentEnd;
  }
  return offset === end ? children : null;
}

/**
 * Tìm vị trí bắt đầu của Cluster/Cues tiếp theo sau một Cluster size không
 * xác định. Chỉ nhận vị trí mà phần tử ở đó có size hợp lệ và (với Cues)
 * phân tích được trọn vẹn — tránh nhận nhầm dãy byte trùng ID nằm trong dữ
 * liệu hình/tiếng của cluster.
 */
function findNextSegmentChild(
  bytes: Uint8Array,
  from: number,
  end: number,
): number | null {
  const patterns = [
    [0x1c, 0x53, 0xbb, 0x6b], // Cues
    [0x1f, 0x43, 0xb6, 0x75], // Cluster
  ];
  for (let i = from; i + 4 <= end; i += 1) {
    for (const pattern of patterns) {
      if (
        bytes[i] !== pattern[0] ||
        bytes[i + 1] !== pattern[1] ||
        bytes[i + 2] !== pattern[2] ||
        bytes[i + 3] !== pattern[3]
      ) {
        continue;
      }
      const element = readEbmlElement(bytes, i, end);
      if (!element || element.unknownSize) continue;
      if (element.id === ID_CUES) {
        // Cues thường là phần tử cuối; đòi hỏi nó kết thúc đúng cuối file
        // và các CuePoint bên trong phân tích được.
        if (element.contentEnd !== end) continue;
        if (readEbmlChildren(bytes, element.contentStart, element.contentEnd)) {
          return i;
        }
      } else if (element.id === ID_CLUSTER) {
        return i;
      }
    }
  }
  return null;
}

function readEbmlUint(
  bytes: Uint8Array,
  start: number,
  end: number,
): number | null {
  if (end - start > 8 || end <= start) return null;
  let value = 0;
  for (let i = start; i < end; i += 1) value = value * 256 + (bytes[i] ?? 0);
  return value;
}

function encodeEbmlId(id: number): Uint8Array {
  const bytes: number[] = [];
  let rest = id;
  while (rest > 0) {
    bytes.unshift(rest % 256);
    rest = Math.floor(rest / 256);
  }
  return new Uint8Array(bytes.length > 0 ? bytes : [0]);
}

/** Size EBML 8 byte: chứa được mọi giá trị thực tế, độ dài cố định. */
function encodeEbmlSize8(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  bytes[0] = 0x01;
  let rest = value;
  for (let i = 7; i >= 1; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return bytes;
}

/** Số nguyên EBML đúng 8 byte để vị trí ghi vào không làm đổi kích thước. */
function encodeEbmlUint8(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  let rest = value;
  for (let i = 7; i >= 0; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return bytes;
}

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

function encodeEbmlElement(id: number, content: Uint8Array): Uint8Array {
  return concatBytes([encodeEbmlId(id), encodeEbmlSize8(content.length), content]);
}

/** Nội dung Info mới: giữ nguyên các trường cũ, thêm Duration ở cuối. */
function buildInfoContent(
  bytes: Uint8Array,
  info: EbmlElement | null,
  durationSeconds: number,
): Uint8Array | null {
  let timestampScale = 1_000_000; // mặc định EBML: 1 đơn vị = 1ms
  const kept: Uint8Array[] = [];
  if (info) {
    const children = readEbmlChildren(bytes, info.contentStart, info.contentEnd);
    if (!children) return null;
    for (const child of children) {
      if (child.id === ID_CRC || child.id === ID_DURATION) continue;
      if (child.id === ID_TIMESTAMP_SCALE) {
        const scale = readEbmlUint(bytes, child.contentStart, child.contentEnd);
        if (scale !== null && scale > 0) timestampScale = scale;
      }
      kept.push(bytes.slice(child.start, child.contentEnd));
    }
  }
  const durationValue = (durationSeconds * 1_000_000_000) / timestampScale;
  const durationContent = new Uint8Array(8);
  new DataView(durationContent.buffer).setFloat64(0, durationValue);
  kept.push(encodeEbmlElement(ID_DURATION, durationContent));
  return concatBytes(kept);
}

/**
 * Dựng lại SeekHead với SeekPosition tính theo bố cục mới. Vị trí luôn ghi
 * 8 byte nên kích thước SeekHead không phụ thuộc giá trị — bố cục tính một
 * lượt là khớp. Trả về null nếu SeekHead cũ không đọc được (khi đó bỏ hẳn
 * SeekHead, trình phát vẫn đọc file bình thường).
 */
function buildSeekHead(
  bytes: Uint8Array,
  seekHead: EbmlElement,
  positionOf: (id: number) => number | null,
): Uint8Array | null {
  const seeks = readEbmlChildren(bytes, seekHead.contentStart, seekHead.contentEnd);
  if (!seeks) return null;
  const entries: Uint8Array[] = [];
  for (const seek of seeks) {
    if (seek.id !== ID_SEEK) continue;
    const fields = readEbmlChildren(bytes, seek.contentStart, seek.contentEnd);
    if (!fields) return null;
    const seekIdField = fields.find((field) => field.id === ID_SEEK_ID);
    if (!seekIdField) continue;
    const targetIdBytes = bytes.slice(
      seekIdField.contentStart,
      seekIdField.contentEnd,
    );
    let targetId = 0;
    for (const byte of targetIdBytes) targetId = targetId * 256 + byte;
    const position = positionOf(targetId);
    if (position === null) continue;
    entries.push(
      encodeEbmlElement(
        ID_SEEK,
        concatBytes([
          encodeEbmlElement(ID_SEEK_ID, targetIdBytes),
          encodeEbmlElement(ID_SEEK_POSITION, encodeEbmlUint8(position)),
        ]),
      ),
    );
  }
  return entries.length > 0
    ? encodeEbmlElement(ID_SEEK_HEAD, concatBytes(entries))
    : null;
}

/** Dựng lại Cues với CueClusterPosition trỏ tới vị trí cluster mới. */
function buildCues(
  bytes: Uint8Array,
  cues: EbmlElement,
  clusterPosition: (oldPosition: number) => number,
): Uint8Array | null {
  const points = readEbmlChildren(bytes, cues.contentStart, cues.contentEnd);
  if (!points) return null;
  const rebuiltPoints: Uint8Array[] = [];
  for (const point of points) {
    if (point.id !== ID_CUE_POINT) {
      if (point.id !== ID_CRC) {
        rebuiltPoints.push(bytes.slice(point.start, point.contentEnd));
      }
      continue;
    }
    const fields = readEbmlChildren(bytes, point.contentStart, point.contentEnd);
    if (!fields) return null;
    const rebuiltFields: Uint8Array[] = [];
    for (const field of fields) {
      if (field.id === ID_CRC) continue;
      if (field.id !== ID_CUE_TRACK_POSITIONS) {
        rebuiltFields.push(bytes.slice(field.start, field.contentEnd));
        continue;
      }
      const trackFields = readEbmlChildren(
        bytes,
        field.contentStart,
        field.contentEnd,
      );
      if (!trackFields) return null;
      const rebuiltTrackFields: Uint8Array[] = [];
      for (const trackField of trackFields) {
        if (trackField.id === ID_CRC) continue;
        if (trackField.id === ID_CUE_CLUSTER_POSITION) {
          const oldPosition = readEbmlUint(
            bytes,
            trackField.contentStart,
            trackField.contentEnd,
          );
          if (oldPosition === null) return null;
          rebuiltTrackFields.push(
            encodeEbmlElement(
              ID_CUE_CLUSTER_POSITION,
              encodeEbmlUint8(clusterPosition(oldPosition)),
            ),
          );
        } else {
          rebuiltTrackFields.push(
            bytes.slice(trackField.start, trackField.contentEnd),
          );
        }
      }
      rebuiltFields.push(
        encodeEbmlElement(ID_CUE_TRACK_POSITIONS, concatBytes(rebuiltTrackFields)),
      );
    }
    rebuiltPoints.push(
      encodeEbmlElement(ID_CUE_POINT, concatBytes(rebuiltFields)),
    );
  }
  return encodeEbmlElement(ID_CUES, concatBytes(rebuiltPoints));
}

function patchWebmDuration(
  bytes: Uint8Array,
  durationSeconds: number,
): Uint8Array | null {
  const header = readEbmlElement(bytes, 0, bytes.length);
  if (!header || header.id !== ID_EBML || header.unknownSize) return null;
  let segment = readEbmlElement(bytes, header.contentEnd, bytes.length);
  if (!segment) {
    // Segment ghi size cố định nhưng file ngắn hơn size đó (bộ ghi chốt
    // size trước khi ghi xong): kẹp về cuối file thay vì bỏ vá.
    const start = header.contentEnd;
    const idLength = ebmlVintLength(bytes[start] ?? 0);
    const sizeOffset = start + idLength;
    const sizeLength =
      sizeOffset < bytes.length
        ? ebmlVintLength(bytes[sizeOffset] ?? 0)
        : 0;
    let id = 0;
    for (let i = 0; i < idLength; i += 1) id = id * 256 + (bytes[start + i] ?? 0);
    if (
      id === ID_SEGMENT &&
      sizeLength > 0 &&
      sizeOffset + sizeLength <= bytes.length
    ) {
      segment = {
        id: ID_SEGMENT,
        start,
        contentStart: sizeOffset + sizeLength,
        contentEnd: bytes.length,
        unknownSize: true,
      };
    }
  }
  if (!segment || segment.id !== ID_SEGMENT) return null;
  const segmentContentStart = segment.contentStart;
  const segmentEnd = segment.contentEnd;
  const children = readEbmlChildren(bytes, segmentContentStart, segmentEnd);
  if (!children || children.length === 0) return null;

  const info = children.find((child) => child.id === ID_INFO) ?? null;

  // Đã có sẵn Duration: ghi đè tại chỗ, không xê dịch byte nào.
  if (info) {
    const infoChildren = readEbmlChildren(
      bytes,
      info.contentStart,
      info.contentEnd,
    );
    const existing = infoChildren?.find((child) => child.id === ID_DURATION);
    if (existing) {
      let timestampScale = 1_000_000;
      const scaleField = infoChildren?.find(
        (child) => child.id === ID_TIMESTAMP_SCALE,
      );
      if (scaleField) {
        const scale = readEbmlUint(
          bytes,
          scaleField.contentStart,
          scaleField.contentEnd,
        );
        if (scale !== null && scale > 0) timestampScale = scale;
      }
      const value = (durationSeconds * 1_000_000_000) / timestampScale;
      const size = existing.contentEnd - existing.contentStart;
      const out = bytes.slice();
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      if (size === 8) view.setFloat64(existing.contentStart, value);
      else if (size === 4) view.setFloat32(existing.contentStart, value);
      else return null;
      return out;
    }
  }

  // Chưa có Duration: dựng lại segment với Info mới, giữ nguyên thứ tự và
  // nội dung các phần tử còn lại, tính lại vị trí trong SeekHead/Cues.
  const infoContent = buildInfoContent(bytes, info, durationSeconds);
  if (!infoContent) return null;
  const newInfo = encodeEbmlElement(ID_INFO, infoContent);

  interface PlannedChild {
    id: number;
    /** Byte sẽ ghi; SeekHead/Cues điền sau khi biết bố cục (kích thước cố định). */
    bytes: Uint8Array | null;
    /** Vị trí cũ tương đối so với đầu nội dung segment (chỉ cluster cần). */
    oldPosition: number;
    newPosition: number;
  }
  const planned: PlannedChild[] = [];
  let infoPlaced = false;
  for (const child of children) {
    if (child.id === ID_INFO && !infoPlaced) {
      planned.push({
        id: ID_INFO,
        bytes: newInfo,
        oldPosition: child.start - segmentContentStart,
        newPosition: 0,
      });
      infoPlaced = true;
    } else if (child.id === ID_SEEK_HEAD || child.id === ID_CUES) {
      planned.push({
        id: child.id,
        bytes: null, // dựng ở dưới, kích thước tính trước được
        oldPosition: child.start - segmentContentStart,
        newPosition: 0,
      });
    } else if (child.id === ID_CRC) {
      // CRC của segment không còn đúng sau khi sửa; bỏ đi.
      continue;
    } else {
      planned.push({
        id: child.id,
        bytes: bytes.slice(child.start, child.contentEnd),
        oldPosition: child.start - segmentContentStart,
        newPosition: 0,
      });
    }
  }
  if (!infoPlaced) {
    // Không có Info: chèn ngay sau SeekHead (nếu có), trước Tracks/Cluster.
    const seekHeadIndex = planned.findIndex((child) => child.id === ID_SEEK_HEAD);
    planned.splice(seekHeadIndex + 1, 0, {
      id: ID_INFO,
      bytes: newInfo,
      oldPosition: -1,
      newPosition: 0,
    });
  }

  const seekHeadElement =
    children.find((child) => child.id === ID_SEEK_HEAD) ?? null;
  const cuesElement = children.find((child) => child.id === ID_CUES) ?? null;

  // Kích thước SeekHead/Cues sau khi dựng lại không phụ thuộc giá trị vị trí
  // (luôn ghi 8 byte) nên dựng thử một lượt để biết kích thước, tính bố cục,
  // rồi dựng thật với vị trí đúng.
  const seekHeadProbe = seekHeadElement
    ? buildSeekHead(bytes, seekHeadElement, (id) =>
        planned.some((child) => child.id === id) ? 0 : null,
      )
    : null;
  const cuesProbe = cuesElement
    ? buildCues(bytes, cuesElement, (oldPosition) => oldPosition)
    : null;
  if (cuesElement && !cuesProbe) return null;

  let cursor = 0;
  for (const child of planned) {
    child.newPosition = cursor;
    const length =
      child.bytes?.length ??
      (child.id === ID_SEEK_HEAD
        ? (seekHeadProbe?.length ?? 0)
        : (cuesProbe?.length ?? 0));
    cursor += length;
  }
  const positionOf = (id: number): number | null =>
    planned.find((child) => child.id === id)?.newPosition ?? null;
  const clusterShifts = planned
    .filter((child) => child.id === ID_CLUSTER)
    .map((child) => ({
      oldPosition: child.oldPosition,
      shift: child.newPosition - child.oldPosition,
    }));
  const clusterPosition = (oldPosition: number): number => {
    let shift = clusterShifts[0]?.shift ?? 0;
    for (const cluster of clusterShifts) {
      if (cluster.oldPosition <= oldPosition) shift = cluster.shift;
    }
    return oldPosition + shift;
  };

  const parts: Uint8Array[] = [
    bytes.slice(0, header.contentEnd),
    // Segment size không xác định (8 byte toàn bit 1): hợp lệ cho WebM và
    // tránh phải tính lại khi nội dung dài thêm.
    encodeEbmlId(ID_SEGMENT),
    new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
  ];
  for (const child of planned) {
    if (child.bytes) {
      parts.push(child.bytes);
    } else if (child.id === ID_SEEK_HEAD && seekHeadElement) {
      const rebuilt = buildSeekHead(bytes, seekHeadElement, positionOf);
      if (rebuilt) parts.push(rebuilt);
    } else if (child.id === ID_CUES && cuesElement) {
      const rebuilt = buildCues(bytes, cuesElement, clusterPosition);
      if (!rebuilt) return null;
      parts.push(rebuilt);
    }
  }
  // Byte thừa sau segment (nếu có) giữ nguyên.
  if (segmentEnd < bytes.length) parts.push(bytes.slice(segmentEnd));
  return concatBytes(parts);
}
