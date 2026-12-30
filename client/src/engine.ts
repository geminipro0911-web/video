// Máy đọc kịch bản + máy vẽ phim của Xưởng video.
// Luồng theo repo geminipro0911-web/video: dán kịch bản chữ -> máy đọc thành
// danh sách cảnh/câu -> vẽ từng khung hình bằng code -> xuất video.
// Mã ở đây tự viết cho Muse Space (dựng ngay trên máy, không qua máy chủ dựng).

export type Kind = "anime" | "kich_tinh" | "ke_chuyen" | "ke_2d" | "ve_tay";
export type Orientation = "portrait" | "landscape";

export interface SceneInfo {
  place: string;
  place2: string | null;
  time: "sang" | "chieu" | "dem";
  cast: string[];
  sign?: string | null; // chữ biển hiệu lớn của cảnh (BIỂN: …), loại Kể chuyện 2D
}

export interface Beat {
  type: "title" | "line" | "board" | "end" | "board_text";
  scene: SceneInfo;
  speaker: string | null; // null = người kể
  text: string;
  emotion: string;
  gesture: string;
  dur: number;
  boardTitle?: string;
  boardNote?: string;
  boardRows?: { label: string; value: string }[];
  big?: string;
  small?: string;
  num?: string;
}

export interface Parsed {
  title: string;
  music: string;
  source: string;
  roles: { name: string; desc: string }[];
  beats: Beat[];
  warnings: string[];
  sceneCount: number;
  totalSec: number;
  episode?: string; // nhãn TẬP ở đầu video (TẬP: 2 hoặc "Tập 2" trong tên)
}

export const KIND_LABEL: Record<Kind, string> = {
  anime: "Anime",
  kich_tinh: "Kịch tính",
  ke_chuyen: "Kể chuyện",
  ke_2d: "Kể chuyện 2D",
  ve_tay: "Vẽ tay",
};

export const KNOWN_PLACES = [
  "phòng trọ", "bếp nhà quê", "sân nhà quê", "cổng làng", "đường làng", "chợ quê",
  "bến sông", "rừng", "sân bay", "chuyến tàu đêm", "xưởng", "ký túc xá",
  "quán cà phê", "văn phòng", "trường học", "thành phố đêm", "biển", "nhà tranh",
  "phòng khách", "bệnh viện", "công viên", "phòng ngủ", "siêu thị", "nhà hàng",
  "cảng", "phòng tin tức", "đường phố", "Hà Nội", "Havana",
  "cổng khu công nghiệp", "khu công nghiệp", "quán cơm", "lớp học", "cổng xưởng",
];

const KNOWN_GESTURES = [
  "cười", "buồn", "khóc", "ngạc nhiên", "lo", "mệt", "thở dài", "vẫy tay",
  "gọi điện", "ôm", "đi", "chạy", "ăn", "làm việc", "lau mồ hôi", "che miệng",
  "gật đầu", "lắc đầu", "chống nạnh", "nhảy mừng", "quỳ", "ôm đầu", "đưa tay",
  "ấm áp", "hiền", "sốc", "vênh", "làm phép", "kéo vali", "ngồi", "đứng",
  "chỉ tay", "khoanh tay", "nghiêm túc", "lo lắng", "trầm ngâm", "trầm giọng",
  "kéo tay", "tức giận", "ngơ ngác", "hốt hoảng",
];

function cleanText(s: string): string {
  return s.replace(/\*/g, "").trim();
}

function lineDur(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(7.5, Math.max(1.7, words / 2.55 + 0.35));
}

function guessTime(place: string): SceneInfo["time"] {
  const p = place.toLowerCase();
  if (/(đêm|tối|khuya)/.test(p)) return "dem";
  if (/(chiều|hoàng hôn)/.test(p)) return "chieu";
  return "sang";
}

const PLACE_HINTS: [RegExp, string][] = [
  [/phòng trọ|ký túc/, "phòng trọ"],
  [/bếp|nấu|mì gói|bát mì/, "bếp nhà quê"],
  [/sân nhà|nhà quê|về quê|mẹ.*sân/, "sân nhà quê"],
  [/cổng làng|đường làng|làng/, "đường làng"],
  [/chợ/, "chợ quê"],
  [/sông|bến/, "bến sông"],
  [/rừng|cây/, "rừng"],
  [/sân bay|máy bay|vé/, "sân bay"],
  [/tàu/, "chuyến tàu đêm"],
  [/xưởng|tan ca|làm thêm|nhà máy|khu công nghiệp/, "cổng khu công nghiệp"],
  [/quán cơm|cơm bình dân/, "quán cơm"],
  [/cà phê|quán/, "quán cà phê"],
  [/văn phòng|công ty|sếp/, "văn phòng"],
  [/trường|lớp học|sinh viên/, "trường học"],
  [/thành phố|phố|đèn/, "thành phố đêm"],
  [/biển|bãi biển/, "biển"],
  [/bệnh viện|bác sĩ/, "bệnh viện"],
  [/công viên/, "công viên"],
  [/cảng|container|tàu hàng/, "cảng"],
  [/tin tức|bản tin|trường quay/, "phòng tin tức"],
  [/đường phố|hà nội|havana/, "đường phố"],
  [/mưa/, "đường làng"],
];

function guessPlace(text: string, fallback: string): string {
  const t = text.toLowerCase();
  for (const [re, place] of PLACE_HINTS) if (re.test(t)) return place;
  return fallback;
}

export function parseScript(script: string, kind: Kind): Parsed {
  if (kind === "ve_tay") return parseVeTay(script);
  const warnings: string[] = [];
  const roles: { name: string; desc: string }[] = [];
  const roleSet = new Set<string>();
  const addRole = (name: string, desc = "") => {
    const n = name.trim();
    if (!n || roleSet.has(n.toLowerCase())) return;
    roleSet.add(n.toLowerCase());
    roles.push({ name: n, desc });
  };

  let title = "Video chưa đặt tên";
  let music = "nhẹ";
  let source = "";
  let episode = "";
  let scene: SceneInfo = { place: "phòng trọ", place2: null, time: "sang", cast: [] };
  let sceneCount = 0;
  const beats: Beat[] = [];
  const pendingGesture = new Map<string, string>();
  let board: { title: string; note: string; rows: { label: string; value: string }[] } | null = null;
  const flushBoard = () => {
    if (board && board.rows.length > 0) {
      beats.push({
        type: "board", scene, speaker: null, text: board.title, emotion: "", gesture: "",
        dur: 2.4 + board.rows.length * 0.7, boardTitle: board.title, boardNote: board.note, boardRows: [...board.rows],
      });
    }
    board = null;
  };

  const lines = script.split(/\r?\n/);
  const hasFormat = lines.some((l) => /^\s*(CẢNH|KỂ|TÊN|VAI)\s*:/i.test(l));

  if (!hasFormat) {
    // Truyện viết thường: máy tự chọn cảnh theo nội dung từng câu.
    const paras = script.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let body = paras.join(" ");
    const firstLine = (lines.find((l) => l.trim()) ?? "").trim();
    if (firstLine && firstLine.length <= 60 && !/[.!?]$/.test(firstLine) && paras.length > 1) {
      title = firstLine;
      body = body.slice(body.indexOf(firstLine) + firstLine.length).trim();
    }
    const sentences = body.match(/[^.!?…]+[.!?…]+["”']?|[^.!?…]+$/g)?.map((s) => s.trim()).filter((s) => s.length > 2) ?? [];
    let place = "phòng trọ";
    beats.push({ type: "title", scene: { place, place2: null, time: "sang", cast: ["Nhân vật"] }, speaker: null, text: title, emotion: "", gesture: "", dur: 2.4 });
    addRole("Nhân vật", "nhân vật chính");
    let lastPlace = "";
    for (const s of sentences.slice(0, 60)) {
      place = guessPlace(s, place);
      if (place !== lastPlace) { sceneCount++; lastPlace = place; }
      beats.push({
        type: "line",
        scene: { place, place2: null, time: /đêm|tối/.test(s.toLowerCase()) ? "dem" : "sang", cast: ["Nhân vật"] },
        speaker: null, text: cleanText(s), emotion: /khóc|buồn|im lặng/.test(s.toLowerCase()) ? "buồn" : /cười|vui/.test(s.toLowerCase()) ? "cười" : "",
        gesture: /gọi điện|điện thoại/.test(s.toLowerCase()) ? "gọi điện" : /đi|về|đứng ở sân bay/.test(s.toLowerCase()) ? "đi" : "",
        dur: lineDur(s),
      });
    }
    if (sentences.length === 0) warnings.push("Chưa có nội dung để dựng. Hãy dán kịch bản hoặc truyện vào ô trên.");
    return finish(title, music, source, roles, beats, warnings, Math.max(1, sceneCount));
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let m: RegExpMatchArray | null;

    if ((m = line.match(/^TÊN\s*:\s*(.+)$/i))) { title = cleanText(m[1] ?? title); continue; }
    if ((m = line.match(/^NHẠC\s*:\s*(.+)$/i))) { music = (m[1] ?? music).trim(); continue; }
    if ((m = line.match(/^NGUỒN\s*:\s*(.+)$/i))) { source = (m[1] ?? "").trim(); continue; }
    if ((m = line.match(/^TẬP\s*:\s*(.+)$/i))) { episode = cleanText(m[1] ?? "").replace(/^tập\s*/i, ""); continue; }
    if ((m = line.match(/^BIỂN\s*:\s*(.+)$/i))) { scene = { ...scene, sign: cleanText(m[1] ?? "") }; continue; }
    if ((m = line.match(/^VAI\s*:\s*(.+)$/i))) {
      for (const part of (m[1] ?? "").split(";")) {
        const [name = "", desc = ""] = part.split("=").map((x) => x.trim());
        if (name) addRole(name, desc);
      }
      continue;
    }
    if ((m = line.match(/^CẢNH\s*:\s*(.+)$/i))) {
      flushBoard();
      const [placePart = "", castPart = ""] = (m[1] ?? "").split("|").map((x) => x.trim());
      const places = placePart.split("+").map((x) => x.trim()).filter(Boolean);
      const place = (places[0] ?? "phòng trọ").replace(/,\s*(sáng|chiều|đêm|tối)\s*$/i, "").trim();
      const cast = castPart.split(",").map((x) => x.trim()).filter(Boolean);
      cast.forEach((c) => addRole(c));
      scene = { place, place2: places[1]?.replace(/,\s*(sáng|chiều|đêm|tối)\s*$/i, "").trim() ?? null, time: guessTime(placePart), cast };
      sceneCount++;
      if (!KNOWN_PLACES.some((p) => place.toLowerCase().includes(p) || p.includes(place.toLowerCase()))) {
        warnings.push(`Cảnh “${place}” máy chưa có hình riêng, sẽ vẽ nền gần giống nhất.`);
      }
      continue;
    }
    if ((m = line.match(/^BẢNG\s*:\s*(.+)$/i))) {
      const [bt = "Bảng", notePart = ""] = (m[1] ?? "").split("|").map((x) => x.trim());
      board = { title: bt, note: notePart.replace(/^ghi chú\s*:\s*/i, ""), rows: [] };
      continue;
    }
    if (board && (m = line.match(/^\+\s*(.+?)\s*=\s*(.+)$/))) {
      board.rows.push({ label: (m[1] ?? "").trim(), value: (m[2] ?? "").trim() });
      continue;
    }
    if ((m = line.match(/^\[([^\]:]+)\s*:\s*([^\]]+)\]$/))) {
      const who = (m[1] ?? "").trim();
      const acts = (m[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      addRole(who);
      if (!scene.cast.includes(who)) scene = { ...scene, cast: [...scene.cast, who] };
      pendingGesture.set(who.toLowerCase(), acts.join(", "));
      for (const a of acts) {
        if (!KNOWN_GESTURES.some((g) => a.toLowerCase().includes(g))) {
          warnings.push(`Cử chỉ “${a}” của ${who} máy chưa biết diễn, sẽ diễn gần giống.`);
        }
      }
      continue;
    }
    if ((m = line.match(/^VÀO\s*:\s*([^(]+)(?:\(([^)]*)\))?/i))) {
      const who = (m[1] ?? "").trim();
      addRole(who);
      if (!scene.cast.includes(who)) scene = { ...scene, cast: [...scene.cast, who] };
      if (m[2]) pendingGesture.set(who.toLowerCase(), m[2].trim());
      continue;
    }
    if ((m = line.match(/^KẾT\s*:\s*(.+)$/i))) {
      flushBoard();
      const parts = (m[1] ?? "").split("|").map((x) => cleanText(x));
      beats.push({
        type: "end", scene, speaker: null, text: parts.join(" "),
        emotion: "cười", gesture: "", dur: 3.4,
        big: parts[0] ?? "", small: parts.slice(1).join(" "),
      });
      continue;
    }
    if ((m = line.match(/^KỂ\s*:\s*(.+)$/i))) {
      const text = cleanText(m[1] ?? "");
      if (board && board.rows.length > 0) {
        beats.push({
          type: "board", scene, speaker: null, text, emotion: "", gesture: "",
          dur: Math.max(lineDur(text), 2.2 + board.rows.length * 0.7),
          boardTitle: board.title, boardNote: board.note, boardRows: [...board.rows],
        });
        board = null;
      } else {
        const first = scene.cast[0];
        beats.push({
          type: "line", scene, speaker: null, text, emotion: "",
          gesture: first ? (pendingGesture.get(first.toLowerCase()) ?? "") : "",
          dur: lineDur(text),
        });
        if (first) pendingGesture.delete(first.toLowerCase());
      }
      continue;
    }
    if ((m = line.match(/^([^:()]{1,30}?)\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/)) && !/^(https?)$/i.test(m[1] ?? "")) {
      const who = (m[1] ?? "").trim();
      const emo = (m[2] ?? "").trim();
      const text = cleanText(m[3] ?? "");
      flushBoard();
      addRole(who);
      if (!scene.cast.includes(who)) scene = { ...scene, cast: [...scene.cast, who] };
      const gesture = [pendingGesture.get(who.toLowerCase()) ?? "", emo].filter(Boolean).join(", ");
      pendingGesture.delete(who.toLowerCase());
      beats.push({ type: "line", scene, speaker: who, text, emotion: emo, gesture, dur: lineDur(text) });
      continue;
    }
    // Dòng lạ: coi như lời kể để không mất nội dung.
    beats.push({ type: "line", scene, speaker: null, text: cleanText(line), emotion: "", gesture: "", dur: lineDur(line) });
  }

  flushBoard();

  const withTitle: Beat[] = [
    { type: "title", scene: beats[0]?.scene ?? scene, speaker: null, text: title, emotion: "", gesture: "", dur: 2.4 },
    ...beats,
  ];
  if (beats.length === 0) warnings.push("Kịch bản chưa có câu thoại/lời kể nào. Kiểm tra lại định dạng CẢNH: / KỂ: / Tên: lời thoại.");
  const ep = episode || (title.match(/tập\s*(\d+)/i)?.[1] ?? "");
  return finish(title, music, source, roles, withTitle, [...new Set(warnings)].slice(0, 6), Math.max(1, sceneCount), ep || undefined);
}

function parseVeTay(script: string): Parsed {
  const warnings: string[] = [];
  let title = "Video vẽ tay";
  let source = "";
  const blocks = script.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const beats: Beat[] = [];
  const scene: SceneInfo = { place: "bảng trắng", place2: null, time: "sang", cast: [] };
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rest: string[] = [];
    for (const l of lines) {
      const tm = l.match(/^TIÊU ĐỀ\s*:\s*(.+)$/i);
      const sm = l.match(/^NGUỒN\s*:\s*(.+)$/i);
      if (tm) { title = cleanText(tm[1] ?? title); continue; }
      if (sm) { source = (sm[1] ?? "").trim(); continue; }
      if (/^KIỂM TRA/i.test(l)) continue;
      rest.push(l.replace(/@[a-z0-9_]+/gi, "").trim());
    }
    const cleaned = rest.filter(Boolean);
    if (cleaned.length === 0) continue;
    const head = cleaned[0] ?? "";
    const spoken = cleaned.slice(1).join(" ");
    const numMatch = head.match(/^(\d+)\.\s*(.*)$/);
    const headText = numMatch ? (numMatch[2] ?? "") : head;
    const [big = "", small = ""] = headText.split("|").map((x) => cleanText(x));
    const text = spoken || big;
    beats.push({
      type: "board_text", scene, speaker: null, text, emotion: "", gesture: "",
      dur: Math.max(2.6, lineDur(text) + 0.6), big, small, num: numMatch?.[1],
    });
  }
  if (beats.length === 0) warnings.push("Chưa có ô nội dung nào. Mỗi ô cách nhau một dòng trống: dòng đầu là chữ viết lên bảng, các dòng sau là lời đọc.");
  const withTitle: Beat[] = [
    { type: "title", scene, speaker: null, text: title, emotion: "", gesture: "", dur: 2.4 },
    ...beats,
  ];
  return finish(title, "nhẹ", source, [], withTitle, warnings, beats.length);
}

function finish(title: string, music: string, source: string, roles: { name: string; desc: string }[], beats: Beat[], warnings: string[], sceneCount: number, episode?: string): Parsed {
  return { title, music, source, roles, beats, warnings, sceneCount, totalSec: beats.reduce((a, b) => a + b.dur, 0), episode };
}

export function beatAt(parsed: Parsed, t: number): { beat: Beat; index: number; local: number; progress: number } {
  let acc = 0;
  for (let i = 0; i < parsed.beats.length; i++) {
    const b = parsed.beats[i];
    if (!b) break;
    if (t < acc + b.dur || i === parsed.beats.length - 1) {
      const local = Math.min(b.dur, Math.max(0, t - acc));
      return { beat: b, index: i, local, progress: b.dur > 0 ? local / b.dur : 1 };
    }
    acc += b.dur;
  }
  const last = parsed.beats[parsed.beats.length - 1] as Beat;
  return { beat: last, index: parsed.beats.length - 1, local: last.dur, progress: 1 };
}

export function beatStart(parsed: Parsed, index: number): number {
  return parsed.beats.slice(0, index).reduce((a, b) => a + b.dur, 0);
}

function srtTime(sec: number): string {
  const ms = Math.round((sec % 1) * 1000);
  const s = Math.floor(sec) % 60;
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
}

export function buildSrt(parsed: Parsed): string {
  let acc = 0;
  const out: string[] = [];
  let n = 1;
  for (const b of parsed.beats) {
    if (b.type !== "title" && b.text.trim()) {
      const label = b.speaker ? `${b.speaker}: ` : "";
      out.push(`${n++}\n${srtTime(acc)} --> ${srtTime(acc + b.dur)}\n${label}${b.text}\n`);
    }
    acc += b.dur;
  }
  return out.join("\n");
}

// ---------- Vẽ ----------

// ---------- Thẻ nhân vật (character sheet) ----------
// Mỗi vai có một "look" cố định: giới tính, kiểu/màu tóc, màu mắt, trang
// phục, màu trang phục, tông da, phụ kiện. Look sinh tự động từ dòng VAI,
// người dùng đổi trong thẻ nhân vật rồi chốt; look đã chốt giữ nguyên diện
// mạo xuyên suốt mọi cảnh và khi xuất video, lưu theo dự án.

export type HairStyle =
  | "long" | "ponytail" | "bob" | "bun" | "twin"
  | "neat" | "spiky" | "sidepart" | "wavy" | "buzz";
export type Outfit =
  | "reporter" | "suit" | "casual" | "student"
  | "rural" | "worker" | "dress" | "hoodie";

export interface CharacterLook {
  gender: "male" | "female";
  hair: HairStyle;
  hairColor: number;
  eyeColor: number;
  outfit: Outfit;
  outfitColor: number;
  pantsColor?: number; // màu quần, dùng cho loại Kể chuyện 2D
  skin: number;
  accessory: number; // 0 không, 1 kính, 2 kẹp tóc/cà vạt hoa, 3 khuyên tai/đồng hồ
  variant: number;
  locked?: boolean;
}

export const HAIR_LABELS: Record<HairStyle, string> = {
  long: "Dài xõa", ponytail: "Buộc đuôi ngựa", bob: "Bob ngang vai",
  bun: "Búi cao", twin: "Hai bên", neat: "Ngắn gọn", spiky: "Vuốt dựng",
  sidepart: "Chẻ ngôi lệch", wavy: "Sóng nhẹ", buzz: "Cắt sát",
};
export const HAIR_STYLES_F: HairStyle[] = ["long", "ponytail", "bob", "bun", "twin"];
export const HAIR_STYLES_M: HairStyle[] = ["neat", "spiky", "sidepart", "wavy", "buzz"];
export const OUTFIT_LABELS: Record<Outfit, string> = {
  reporter: "Phóng viên (vest + thẻ báo)", suit: "Vest lịch lãm",
  casual: "Thường ngày", student: "Học sinh / sinh viên",
  rural: "Áo bà ba quê", worker: "Công nhân / kỹ thuật",
  dress: "Váy liền", hoodie: "Hoodie trẻ trung",
};
export const HAIR_COLORS = [
  { name: "Đen", hex: "#2a2320" }, { name: "Nâu đậm", hex: "#4a2e20" },
  { name: "Hạt dẻ", hex: "#7a4a2b" }, { name: "Nâu sáng", hex: "#a9743f" },
  { name: "Đỏ rượu", hex: "#8c3b4a" }, { name: "Xanh đen", hex: "#26354f" },
  { name: "Vàng cát", hex: "#d9b36c" }, { name: "Bạc", hex: "#c9ccd6" },
];
export const EYE_COLORS = [
  { name: "Nâu", hex: "#6b4226" }, { name: "Đen", hex: "#2b2118" },
  { name: "Hổ phách", hex: "#b07a2a" }, { name: "Xanh lục", hex: "#2e8b6e" },
  { name: "Xanh dương", hex: "#3a6ea5" }, { name: "Tím", hex: "#7a5aa0" },
];
export const OUTFIT_COLORS = [
  { name: "San hô", hex: "#e85d43" }, { name: "Ngọc", hex: "#12876f" },
  { name: "Navy", hex: "#2c4a7c" }, { name: "Đỏ đô", hex: "#8c2f3e" },
  { name: "Vàng mù tạt", hex: "#d9a441" }, { name: "Hồng", hex: "#e56399" },
  { name: "Xanh lá", hex: "#4d9e57" }, { name: "Tím", hex: "#7a5aa0" },
  { name: "Xanh trời", hex: "#5b8def" }, { name: "Xám than", hex: "#3c4048" },
];
const SKINS = ["#ffe3c2", "#ffd9b3", "#f7c59f", "#e8a878"];

// Bảng màu phẳng rực cho loại Kể chuyện 2D: áo màu trơn, quần sẫm.
export const SHIRT_COLORS_2D = [
  { name: "Xanh dương", hex: "#5b8def" }, { name: "Cam", hex: "#f59e0b" },
  { name: "Đỏ", hex: "#e63946" }, { name: "Xanh lá", hex: "#3fae5a" },
  { name: "Vàng", hex: "#f2c531" }, { name: "Hồng", hex: "#ef6aa5" },
  { name: "Tím", hex: "#8b5cf6" }, { name: "Ngọc", hex: "#14b8a6" },
  { name: "Trắng", hex: "#f8fafc" }, { name: "Đen", hex: "#26221f" },
];
export const PANTS_COLORS = [
  { name: "Xanh sẫm", hex: "#2c3a5e" }, { name: "Xám than", hex: "#3c4048" },
  { name: "Đen", hex: "#26221f" }, { name: "Nâu", hex: "#5b4232" },
  { name: "Xanh rêu", hex: "#3f5a3a" }, { name: "Đỏ đô", hex: "#7c2d3e" },
  { name: "Be", hex: "#c9b18c" }, { name: "Xanh trời", hex: "#7fb2e5" },
];

function guessOutfit(desc: string, gender: "male" | "female"): Outfit {
  const d = desc.toLowerCase();
  if (/phóng viên|báo chí|mc|dẫn chương trình|biên tập/.test(d)) return "reporter";
  if (/bình luận|tổng tài|giám đốc|sếp|doanh nhân|luật sư|chủ tịch|phú ông|phú bà/.test(d)) return "suit";
  if (/học sinh|sinh viên|học trò/.test(d)) return "student";
  if (/mẹ quê|bà quê|nông dân|quê|bà cụ|mẹ chồng|bà|mẹ/.test(d)) return "rural";
  if (/công nhân|xưởng|kỹ thuật|lao động|thợ/.test(d)) return "worker";
  if (/thư ký|văn phòng|công chức/.test(d)) return gender === "female" ? "reporter" : "suit";
  if (/tiểu thư|công chúa|diễn viên|ca sĩ/.test(d)) return gender === "female" ? "dress" : "suit";
  return "casual";
}

/** Look mặc định của một vai, suy từ tên + mô tả trong dòng VAI. */
export function defaultLook(name: string, desc: string, variant = 0, kind?: Kind): CharacterLook {
  const h = hash(`${name}|${desc}|${variant}`);
  const gender = roleGender(name, desc);
  const elder = isElder(name, desc);
  const outfit = guessOutfit(desc, gender);
  const hairs = gender === "female" ? HAIR_STYLES_F : HAIR_STYLES_M;
  let hair: HairStyle = hairs[h % hairs.length] ?? hairs[0]!;
  if (elder && gender === "female") hair = "bun";
  if (outfit === "reporter" && gender === "female" && variant === 0) hair = "long";
  if (outfit === "suit" && gender === "male" && variant === 0) hair = "sidepart";
  const flat = kind === "ke_2d";
  return {
    gender,
    hair: flat && gender === "female" && variant === 0 ? "long"
      : flat && gender === "male" && variant === 0
        ? (/tóc dựng|vuốt dựng/.test(desc.toLowerCase()) ? "spiky" : h % 2 ? "spiky" : "sidepart")
      : hair,
    // Kể chuyện 2D: tóc đen mảng lớn, áo màu trơn rực, quần sẫm như mẫu truyện mạng.
    hairColor: elder ? 7 : flat ? 0 : h % 6,
    eyeColor: (h >>> 3) % 3,
    outfit,
    outfitColor: flat ? (hash(name) >>> 3) % 8 // áo màu trơn rực, khác nhau theo tên vai
      : outfit === "suit" ? 9 : outfit === "reporter" ? 2 : (h >>> 5) % OUTFIT_COLORS.length,
    pantsColor: (h >>> 11) % 4,
    skin: (h >>> 7) % SKINS.length,
    accessory: flat
      ? ((h >>> 9) % 4 === 0 ? 1 : (h >>> 9) % 4 === 1 && gender === "female" ? 2 : 0)
      : outfit === "suit" && gender === "male" ? 1 : (h >>> 9) % 4,
    variant,
  };
}

/** Biến thể khác khi bấm "Tạo lại": đổi tóc/màu/phụ kiện, giữ vai trò trang phục. */
export function variantLook(look: CharacterLook, name: string, desc: string, kind?: Kind): CharacterLook {
  const next = defaultLook(name, desc, look.variant + 1, kind);
  return {
    ...next,
    gender: look.gender,
    outfit: look.outfit,
    // Kể chuyện 2D: "Tạo lại" đổi màu áo/quần rõ rệt
    outfitColor: kind === "ke_2d" ? (look.outfitColor + 1 + (next.variant % 3)) % 8 : next.outfitColor,
    pantsColor: kind === "ke_2d" ? ((look.pantsColor ?? 0) + 1) % PANTS_COLORS.length : next.pantsColor,
    locked: false,
    hair: look.gender === "female"
      ? HAIR_STYLES_F[(HAIR_STYLES_F.indexOf(look.hair) + 1 + (next.variant % 2)) % HAIR_STYLES_F.length] ?? next.hair
      : HAIR_STYLES_M[(HAIR_STYLES_M.indexOf(look.hair) + 1 + (next.variant % 2)) % HAIR_STYLES_M.length] ?? next.hair,
  };
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function isFemale(name: string, desc: string): boolean {
  return /(^|\s)(mẹ|bà|chị|cô|nữ|vợ|nàng)(\s|$|,)|em gái|con gái|phú bà|tiểu thư|học sinh nữ|sinh viên nữ/i.test(`${name} ${desc}`);
}
function isElder(name: string, desc: string): boolean {
  return /(^|\s)(mẹ|bà|bụt|ông|cha|bố|già)(\s|$|,)|phú ông|bà cụ/i.test(`${name} ${desc}`);
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

type PlaceCat = "room" | "kitchen" | "yard" | "village" | "market" | "river" | "forest" | "airport" | "train" | "factory" | "cafe" | "office" | "school" | "city" | "sea" | "park" | "hospital" | "house" | "port" | "newsroom" | "street";

function placeCat(place: string): PlaceCat {
  const p = place.toLowerCase();
  if (/phòng tin tức|trường quay|studio|bản tin|tin tức/.test(p)) return "newsroom";
  if (/cảng|hải cảng|bến tàu|kho hàng|container/.test(p)) return "port";
  if (/bếp/.test(p)) return "kitchen";
  if (/sân nhà|sân quê/.test(p)) return "yard";
  if (/cổng làng|đường làng|làng/.test(p)) return "village";
  if (/chợ|siêu thị/.test(p)) return "market";
  if (/sông|bến/.test(p)) return "river";
  if (/rừng/.test(p)) return "forest";
  if (/sân bay/.test(p)) return "airport";
  if (/tàu/.test(p)) return "train";
  if (/xưởng|nhà máy|khu công nghiệp|cổng xưởng/.test(p)) return "factory";
  if (/cà phê|nhà hàng|quán/.test(p)) return "cafe";
  if (/văn phòng|công ty/.test(p)) return "office";
  if (/trường|lớp/.test(p)) return "school";
  if (/đường phố|hà nội|havana|phố cổ/.test(p)) return "street";
  if (/thành phố|phố/.test(p)) return "city";
  if (/biển/.test(p)) return "sea";
  if (/công viên/.test(p)) return "park";
  if (/bệnh viện/.test(p)) return "hospital";
  if (/nhà tranh|nhà/.test(p)) return "house";
  return "room";
}

const SKY: Record<string, [string, string, string]> = {
  sang: ["#7ec8f2", "#cdeffd", "#fef3d8"],
  chieu: ["#7a5aa0", "#ff9e6e", "#ffd9a8"],
  dem: ["#101a3d", "#26355e", "#3a4a7d"],
};

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(255,220,150,0)");
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function tree(ctx: CanvasRenderingContext2D, x: number, groundY: number, h: number, u: number, night: boolean, tone = 0) {
  ctx.fillStyle = night ? "#3a2c22" : "#6b4429";
  ctx.beginPath();
  ctx.moveTo(x - 7 * u, groundY);
  ctx.quadraticCurveTo(x - 3 * u, groundY - h * 0.5, x - 12 * u, groundY - h * 0.72);
  ctx.lineTo(x - 4 * u, groundY - h * 0.74);
  ctx.quadraticCurveTo(x, groundY - h * 0.55, x + 10 * u, groundY - h * 0.78);
  ctx.lineTo(x + 16 * u, groundY - h * 0.74);
  ctx.quadraticCurveTo(x + 4 * u, groundY - h * 0.45, x + 7 * u, groundY);
  ctx.closePath(); ctx.fill();
  const greens = night ? ["#1f4633", "#27543a", "#2e5c3e"] : ["#2f7d43", "#3f9e4d", "#57b368"];
  const blobs: [number, number, number][] = [
    [0, -h * 0.86, h * 0.3], [-h * 0.2, -h * 0.72, h * 0.22],
    [h * 0.2, -h * 0.74, h * 0.24], [0, -h * 0.68, h * 0.26],
  ];
  blobs.forEach(([dx, dy, r], i) => {
    ctx.fillStyle = greens[(i + tone) % 3] ?? greens[0]!;
    ctx.beginPath(); ctx.arc(x + dx, groundY + dy, r, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = night ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.18)";
  ctx.beginPath(); ctx.arc(x - h * 0.1, groundY - h * 0.92, h * 0.16, 0, Math.PI * 2); ctx.fill();
}

function lampPost(ctx: CanvasRenderingContext2D, x: number, groundY: number, h: number, u: number, night: boolean, t: number) {
  ctx.strokeStyle = night ? "#1c2436" : "#4a5568";
  ctx.lineWidth = 7 * u; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x, groundY); ctx.lineTo(x, groundY - h); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, groundY - h); ctx.quadraticCurveTo(x + 26 * u, groundY - h - 8 * u, x + 44 * u, groundY - h + 4 * u); ctx.stroke();
  const lx = x + 46 * u, ly = groundY - h + 10 * u;
  if (night) glow(ctx, lx, ly, 95 * u, "rgba(255,205,110,.85)", 0.55 + Math.sin(t * 7 + x) * 0.03);
  ctx.fillStyle = night ? "#ffd98a" : "#e8eef4";
  ctx.beginPath(); ctx.arc(lx, ly, 11 * u, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = night ? "#1c2436" : "#4a5568"; ctx.lineWidth = 3 * u; ctx.stroke();
  if (night) {
    ctx.fillStyle = "rgba(255,205,110,.13)";
    ctx.beginPath();
    ctx.moveTo(lx, ly); ctx.lineTo(lx - 62 * u, groundY); ctx.lineTo(lx + 74 * u, groundY);
    ctx.closePath(); ctx.fill();
  }
}

function buildingRow(ctx: CanvasRenderingContext2D, W: number, groundY: number, H: number, u: number, night: boolean, seed: string, alpha: number, offset: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  let x = -W * 0.05 + offset;
  let i = 0;
  while (x < W * 1.05) {
    const bw = W * (0.13 + (hash(`${seed}w${i}`) % 10) / 90);
    const bh = H * (0.3 + (hash(`${seed}h${i}`) % 26) / 100);
    const tones = night ? ["#1b2748", "#232f57", "#2a3866"] : ["#a8c3dc", "#bcd2e6", "#9db8d2"];
    ctx.fillStyle = tones[i % 3] ?? tones[0]!;
    ctx.fillRect(x, groundY - bh, bw, bh);
    ctx.fillStyle = night ? "#141e3a" : "#8fb0cc";
    ctx.fillRect(x, groundY - bh, bw, 8 * u);
    for (let r = 0; r < Math.floor(bh / (42 * u)); r++) {
      for (let c = 0; c < Math.floor(bw / (34 * u)); c++) {
        const lit = hash(`${seed}-${i}-${r}-${c}`) % 3 !== 0;
        ctx.fillStyle = night ? (lit ? "#ffd98a" : "rgba(255,255,255,.14)") : "rgba(255,255,255,.55)";
        ctx.fillRect(x + (12 + c * 34) * u, groundY - bh + (20 + r * 42) * u, 17 * u, 23 * u);
      }
    }
    x += bw + 10 * u;
    i++;
  }
  ctx.restore();
}

function particles(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, night: boolean, u: number) {
  for (let i = 0; i < 26; i++) {
    const speed = 6 + (hash(`p${i}`) % 10);
    const x = ((hash(`px${i}`) % 1000) / 1000 * W + t * speed * u) % W;
    const y = (hash(`py${i}`) % 700) / 1000 * H + Math.sin(t * 1.4 + i) * 9 * u;
    ctx.fillStyle = night ? `rgba(255,230,160,${0.35 + (i % 4) * 0.12})` : "rgba(255,255,255,.5)";
    ctx.beginPath(); ctx.arc(x, y, (night ? 2.6 : 2) * u, 0, Math.PI * 2); ctx.fill();
  }
}

// ---------- Bối cảnh phẳng pastel cho Kể chuyện 2D ----------
// Màu phẳng, hình khối đơn giản, biển chữ lớn: cổng khu công nghiệp/nhà
// xưởng, phòng trọ, quán cơm, đường phố, chợ, quê nhà, văn phòng, lớp học.
function drawFlatBackground(ctx: CanvasRenderingContext2D, W: number, H: number, scene: SceneInfo, t: number) {
  const cat = placeCat(scene.place);
  const night = scene.time === "dem";
  const dusk = scene.time === "chieu";
  const u = W / 720;
  const groundY = H > W ? H * 0.76 : H * 0.8;
  const indoor = cat === "room" || cat === "kitchen" || cat === "house";

  // trời / tường phẳng pastel
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  if (indoor) { sky.addColorStop(0, night ? "#4a4258" : "#fdeeda"); sky.addColorStop(1, night ? "#3a3348" : "#fbd9b8"); }
  else if (night) { sky.addColorStop(0, "#1f2748"); sky.addColorStop(1, "#39477a"); }
  else if (dusk) { sky.addColorStop(0, "#f49a6b"); sky.addColorStop(1, "#fbd0a0"); }
  else { sky.addColorStop(0, "#f6b17a"); sky.addColorStop(1, "#fbdcae"); }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, groundY);

  if (!indoor) {
    // mặt trời / mặt trăng tròn + mây trắng
    ctx.fillStyle = night ? "#f5edd0" : "#ffd94d";
    ctx.beginPath(); ctx.arc(W * 0.84, H * 0.13, 52 * u, 0, Math.PI * 2); ctx.fill();
    if (night) {
      ctx.fillStyle = "rgba(255,255,255,.85)";
      for (let i = 0; i < 22; i++) {
        const sx = ((hash(`fs${i}`) % 1000) / 1000) * W;
        const sy = ((hash(`fsy${i}`) % 260) / 1000) * H;
        ctx.beginPath(); ctx.arc(sx, sy, 2.4 * u, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.fillStyle = night ? "rgba(255,255,255,.25)" : "rgba(255,255,255,.92)";
    const cloud = (cx: number, cy: number, s: number) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 62 * s * u, 24 * s * u, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - 38 * s * u, cy + 8 * s * u, 40 * s * u, 18 * s * u, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 40 * s * u, cy + 8 * s * u, 42 * s * u, 19 * s * u, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    cloud(W * 0.2 + Math.sin(t * 0.14) * 14 * u, H * 0.12, 1);
    cloud(W * 0.58 + Math.sin(t * 0.1 + 2) * 10 * u, H * 0.2, 0.7);
  }

  const signDefault: Partial<Record<PlaceCat, string>> = {
    factory: "KHU CÔNG NGHIỆP", market: "CHỢ", school: "TRƯỜNG HỌC",
    office: "VĂN PHÒNG", village: "LÀNG QUÊ", hospital: "BỆNH VIỆN",
    airport: "SÂN BAY", port: "CẢNG", newsroom: "TIN TỨC",
    cafe: /cơm/.test(scene.place.toLowerCase()) ? "QUÁN CƠM" : "QUÁN CÀ PHÊ",
    street: scene.place.toUpperCase(), city: "THÀNH PHỐ",
  };
  const sign = (scene.sign || signDefault[cat] || "").toUpperCase();

  if (indoor) {
    // phòng trọ / bếp / nhà: cửa sổ, tranh, giường/bàn phẳng
    ctx.fillStyle = night ? "#2c3550" : "#bfe3f5";
    rr(ctx, W * 0.08, H * 0.14, W * 0.34, H * 0.3, 14 * u); ctx.fill();
    ctx.strokeStyle = "#8a6a4a"; ctx.lineWidth = 8 * u; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W * 0.25, H * 0.14); ctx.lineTo(W * 0.25, H * 0.44);
    ctx.moveTo(W * 0.08, H * 0.29); ctx.lineTo(W * 0.42, H * 0.29);
    ctx.stroke();
    if (!night) {
      ctx.fillStyle = "#ffd94d";
      ctx.beginPath(); ctx.arc(W * 0.33, H * 0.21, 24 * u, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = "#fff";
    rr(ctx, W * 0.56, H * 0.16, W * 0.3, H * 0.2, 10 * u); ctx.fill();
    ctx.strokeStyle = "rgba(38,34,31,.35)"; ctx.lineWidth = 3 * u; ctx.stroke();
    ctx.fillStyle = "#e63946"; ctx.textAlign = "center";
    ctx.font = `800 ${Math.round(30 * u)}px "Be Vietnam Pro", sans-serif`;
    wrap(ctx, sign || "CỐ LÊN!", W * 0.26).slice(0, 2)
      .forEach((ln, i) => ctx.fillText(ln, W * 0.71, H * 0.235 + i * 38 * u));
    // giường / bàn thấp hai bên
    ctx.fillStyle = "#5b8def";
    rr(ctx, W * 0.03, groundY - 92 * u, W * 0.34, 92 * u, 12 * u); ctx.fill();
    ctx.fillStyle = "#fff";
    rr(ctx, W * 0.05, groundY - 118 * u, W * 0.13, 40 * u, 10 * u); ctx.fill();
    ctx.fillStyle = "#b07a4a";
    rr(ctx, W * 0.68, groundY - 110 * u, W * 0.28, 22 * u, 8 * u); ctx.fill();
    ctx.fillRect(W * 0.7, groundY - 88 * u, 16 * u, 88 * u);
    ctx.fillRect(W * 0.9, groundY - 88 * u, 16 * u, 88 * u);
  } else if (cat === "village" || cat === "yard" || cat === "forest" || cat === "park" || cat === "river" || cat === "sea") {
    // quê nhà: đồi, nhà mái ngói, cây tròn
    ctx.fillStyle = night ? "#2e4a3a" : "#8fd08a";
    ctx.beginPath(); ctx.ellipse(W * 0.15, groundY + 10 * u, W * 0.55, H * 0.16, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = night ? "#35543f" : "#a5dd9b";
    ctx.beginPath(); ctx.ellipse(W * 0.9, groundY + 10 * u, W * 0.5, H * 0.13, 0, Math.PI, Math.PI * 2); ctx.fill();
    const hx = W * 0.3, hy = groundY - 210 * u;
    ctx.fillStyle = night ? "#6b5a4a" : "#fff3d9";
    ctx.fillRect(hx, hy, W * 0.4, 210 * u);
    ctx.fillStyle = "#c94f3d";
    ctx.beginPath();
    ctx.moveTo(hx - 26 * u, hy); ctx.lineTo(hx + W * 0.2, hy - 104 * u); ctx.lineTo(hx + W * 0.4 + 26 * u, hy);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#7a4a2b";
    rr(ctx, hx + W * 0.16, groundY - 128 * u, W * 0.09, 128 * u, 8 * u); ctx.fill();
    ctx.fillStyle = night ? "#ffd98a" : "#bfe3f5";
    ctx.fillRect(hx + 34 * u, hy + 52 * u, 62 * u, 62 * u);
    ctx.fillRect(hx + W * 0.4 - 96 * u, hy + 52 * u, 62 * u, 62 * u);
    for (const tx of [W * 0.12, W * 0.86]) {
      ctx.fillStyle = "#7a4a2b";
      ctx.fillRect(tx - 9 * u, groundY - 150 * u, 18 * u, 150 * u);
      ctx.fillStyle = night ? "#2e5c3e" : "#3fae5a";
      ctx.beginPath(); ctx.arc(tx, groundY - 205 * u, 74 * u, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(tx - 52 * u, groundY - 160 * u, 48 * u, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(tx + 52 * u, groundY - 160 * u, 48 * u, 0, Math.PI * 2); ctx.fill();
    }
    if (cat === "sea" || cat === "river") {
      ctx.fillStyle = night ? "#2c4a7c" : "#6ec6e8";
      ctx.fillRect(0, groundY - 66 * u, W, 66 * u);
      ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 4 * u; ctx.lineCap = "round";
      for (let i = 0; i < 5; i++) {
        const wy = groundY - (46 - i * 11) * u;
        ctx.beginPath();
        ctx.moveTo(W * (0.08 + i * 0.17), wy);
        ctx.lineTo(W * (0.2 + i * 0.17), wy);
        ctx.stroke();
      }
    }
  } else {
    // tòa nhà / cổng xưởng phẳng + biển chữ lớn
    const bx = W * 0.03, bw = W * 0.94;
    const by = H * 0.3, bh = groundY - by;
    ctx.fillStyle = night ? "#4a5878" : "#dbe7f2";
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = night ? "#39466a" : "#b9cfe2";
    ctx.fillRect(bx, by, bw, 18 * u);
    // dải biển xanh chữ trắng
    const bandH = 84 * u;
    ctx.fillStyle = "#2563eb";
    ctx.fillRect(bx, by + 34 * u, bw, bandH);
    if (sign) {
      ctx.fillStyle = "#fff"; ctx.textAlign = "center";
      let size = 58 * u;
      ctx.font = `900 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
      while (ctx.measureText(sign).width > bw * 0.92 && size > 24 * u) {
        size -= 4 * u;
        ctx.font = `900 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
      }
      ctx.fillText(sign, W / 2, by + 34 * u + bandH / 2 + size * 0.36);
    }
    // hàng cửa sổ chữ nhật
    const winY = by + 34 * u + bandH + 34 * u;
    const cols = 5;
    for (let i = 0; i < cols; i++) {
      const wx = bx + bw * (0.07 + i * 0.185);
      ctx.fillStyle = night ? "#ffd98a" : "#9fd0ee";
      rr(ctx, wx, winY, bw * 0.12, 62 * u, 8 * u); ctx.fill();
      if (cat === "factory" || cat === "office" || cat === "school") {
        ctx.fillStyle = night ? "rgba(255,217,138,.75)" : "#b7ddf2";
        rr(ctx, wx, winY + 92 * u, bw * 0.12, 52 * u, 8 * u); ctx.fill();
      }
    }
    if (cat === "factory") {
      // cột cổng + thanh chắn hai bên
      for (const px of [W * 0.045, W * 0.915]) {
        ctx.fillStyle = "#8a8f98";
        ctx.fillRect(px, groundY - 300 * u, 34 * u, 300 * u);
        ctx.fillStyle = "#e63946";
        ctx.fillRect(px - 6 * u, groundY - 322 * u, 46 * u, 26 * u);
      }
      ctx.fillStyle = "#f2c531";
      ctx.fillRect(W * 0.045, groundY - 26 * u, W * 0.91, 12 * u);
    }
    if (cat === "cafe" || cat === "market") {
      // mái hiên sọc + bàn/quầy
      const awY = winY + 92 * u;
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = i % 2 ? "#fff" : "#e63946";
        ctx.beginPath();
        ctx.moveTo(bx + (bw / 10) * i, awY);
        ctx.lineTo(bx + (bw / 10) * (i + 1), awY);
        ctx.lineTo(bx + (bw / 10) * (i + 1) - 10 * u, awY + 52 * u);
        ctx.lineTo(bx + (bw / 10) * i + 10 * u, awY + 52 * u);
        ctx.closePath(); ctx.fill();
      }
      for (const tx of [W * 0.14, W * 0.78]) {
        ctx.fillStyle = "#b07a4a";
        ctx.beginPath(); ctx.ellipse(tx, groundY - 66 * u, 62 * u, 16 * u, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(tx - 7 * u, groundY - 66 * u, 14 * u, 66 * u);
      }
    }
    if (cat === "school") {
      ctx.strokeStyle = "#8a8f98"; ctx.lineWidth = 6 * u;
      ctx.beginPath(); ctx.moveTo(W * 0.88, by - 120 * u); ctx.lineTo(W * 0.88, groundY); ctx.stroke();
      ctx.fillStyle = "#e63946";
      ctx.beginPath();
      ctx.moveTo(W * 0.88, by - 120 * u); ctx.lineTo(W * 0.88 + 64 * u, by - 102 * u); ctx.lineTo(W * 0.88, by - 84 * u);
      ctx.closePath(); ctx.fill();
    }
  }

  // mặt đất xám + vạch trắng
  ctx.fillStyle = indoor ? (night ? "#5a4a3d" : "#c9a87c") : night ? "#4c5160" : "#8a8f98";
  ctx.fillRect(0, groundY, W, H - groundY);
  ctx.fillStyle = indoor ? "rgba(0,0,0,.12)" : night ? "#3d414e" : "#767c88";
  ctx.fillRect(0, groundY, W, 16 * u);
  if (!indoor) {
    ctx.fillStyle = "rgba(255,255,255,.75)";
    for (let i = 0; i < 4; i++) ctx.fillRect(W * (0.06 + i * 0.26), groundY + (H - groundY) * 0.42, W * 0.14, 9 * u);
  }
}

function drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number, scene: SceneInfo, t: number, kind: Kind) {
  if (kind === "ke_2d") { drawFlatBackground(ctx, W, H, scene, t); return; }
  const cat = placeCat(scene.place);
  const night = scene.time === "dem";
  const dusk = scene.time === "chieu";
  const indoor = ["room", "kitchen", "factory", "cafe", "office", "school", "hospital", "train", "newsroom"].includes(cat);
  const u = Math.min(W / 720, H / 900);
  const groundY = H * 0.8;
  const pan = Math.sin(t * 0.11) * 9 * u; // parallax nhẹ

  if (kind === "ke_chuyen") {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, night ? "#1e2447" : "#fdf3d8");
    g.addColorStop(1, night ? "#2c3560" : "#f7e3ba");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (indoor) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (cat === "newsroom") { g.addColorStop(0, "#16213f"); g.addColorStop(1, "#24365e"); }
    else if (night) { g.addColorStop(0, "#4a3b52"); g.addColorStop(1, "#372b42"); }
    else if (dusk) { g.addColorStop(0, "#f7cfa0"); g.addColorStop(1, "#eebd8d"); }
    else { g.addColorStop(0, "#ffe9d2"); g.addColorStop(1, "#ffd9ae"); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // tường sau phối cảnh: hai tường bên thu vào
    ctx.fillStyle = night || cat === "newsroom" ? "rgba(0,0,0,.16)" : "rgba(160,100,50,.1)";
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.1, H * 0.08); ctx.lineTo(W * 0.1, groundY); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W * 0.9, H * 0.08); ctx.lineTo(W * 0.9, groundY); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  } else {
    const [top, mid, low] = SKY[scene.time] ?? SKY.sang!;
    const g = ctx.createLinearGradient(0, 0, 0, groundY);
    g.addColorStop(0, top); g.addColorStop(0.62, mid); g.addColorStop(1, low);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, groundY + 2);
    // mặt trời / trăng + quầng sáng
    const sx = W * 0.8 + pan * 0.4, sy = H * (dusk ? 0.3 : 0.13);
    glow(ctx, sx, sy, W * 0.24, night ? "rgba(220,230,255,.8)" : "rgba(255,215,110,.9)", night ? 0.35 : 0.6);
    ctx.fillStyle = night ? "#f5ead9" : "#ffd94d";
    ctx.beginPath(); ctx.arc(sx, sy, W * 0.045, 0, Math.PI * 2); ctx.fill();
    if (night) {
      ctx.fillStyle = top;
      ctx.beginPath(); ctx.arc(sx + W * 0.02, sy - W * 0.012, W * 0.04, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.9)";
      for (let i = 0; i < 46; i++) {
        const x = (hash(`s${i}`) % 1000) / 1000 * W;
        const y = (hash(`t${i}`) % 380) / 1000 * H;
        const tw = 0.5 + Math.abs(Math.sin(t * 1.6 + i * 1.7)) * 0.5;
        ctx.globalAlpha = tw;
        ctx.fillRect(x, y, 3 * u, 3 * u);
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = dusk ? "rgba(255,220,200,.85)" : "rgba(255,255,255,.92)";
      for (let i = 0; i < 4; i++) {
        const cx = ((t * 11 * u + i * W * 0.34 + pan) % (W * 1.35)) - W * 0.18;
        const cy = H * (0.07 + i * 0.045);
        ctx.beginPath();
        ctx.ellipse(cx, cy, W * 0.1, H * 0.02, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + W * 0.06, cy + 7 * u, W * 0.075, H * 0.016, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - W * 0.06, cy + 8 * u, W * 0.06, H * 0.014, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // chim xa
      ctx.strokeStyle = "rgba(60,70,90,.65)"; ctx.lineWidth = 2.6 * u; ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        const bx = ((t * 26 * u + i * W * 0.3) % (W * 1.2)) - W * 0.1;
        const by = H * (0.16 + i * 0.035) + Math.sin(t * 3 + i) * 4 * u;
        const flap = Math.sin(t * 9 + i * 2) * 6 * u;
        ctx.beginPath();
        ctx.moveTo(bx - 13 * u, by + flap); ctx.quadraticCurveTo(bx, by - 5 * u, bx, by);
        ctx.quadraticCurveTo(bx, by - 5 * u, bx + 13 * u, by + flap);
        ctx.stroke();
      }
    }
    // đồi / skyline xa (hậu cảnh)
    if (["yard", "house", "village", "forest", "park", "river", "sea", "market"].includes(cat)) {
      ctx.fillStyle = night ? "#22392c" : dusk ? "#7a9a5e" : "#8fce6e";
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      for (let x = 0; x <= W; x += W / 8) {
        ctx.quadraticCurveTo(x + W / 16, groundY - H * (0.1 + (hash(`hill${x}`) % 6) / 100), x + W / 8, groundY - H * 0.045);
      }
      ctx.lineTo(W, groundY); ctx.closePath(); ctx.fill();
    }
    if (["city", "street", "port", "airport"].includes(cat)) {
      buildingRow(ctx, W, groundY, H, u, night, "far", 0.55, pan * 0.6);
    }
    // mặt đất
    const gg = ctx.createLinearGradient(0, groundY, 0, H);
    if (cat === "city" || cat === "street" || cat === "port" || cat === "airport") {
      gg.addColorStop(0, night ? "#2c3247" : "#8b93a3");
      gg.addColorStop(1, night ? "#1d2233" : "#6e7686");
    } else {
      gg.addColorStop(0, night ? "#2e4a3a" : "#7cc25e");
      gg.addColorStop(1, night ? "#1f3529" : "#5da34a");
    }
    ctx.fillStyle = gg; ctx.fillRect(0, groundY, W, H - groundY);
  }

  ctx.save();
  if (indoor && cat !== "newsroom") {
    // sàn gỗ phối cảnh
    const fg = ctx.createLinearGradient(0, groundY, 0, H);
    fg.addColorStop(0, night ? "#3a2c3f" : "#d99e68");
    fg.addColorStop(1, night ? "#2a1f30" : "#b97f4c");
    ctx.fillStyle = fg; ctx.fillRect(0, groundY, W, H - groundY);
    ctx.strokeStyle = night ? "rgba(0,0,0,.3)" : "rgba(120,70,35,.35)";
    ctx.lineWidth = 2.4 * u;
    for (let i = -4; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * W * 0.07, groundY);
      ctx.lineTo(W / 2 + i * W * 0.17, H);
      ctx.stroke();
    }
    for (let i = 1; i < 4; i++) {
      const y = groundY + (H - groundY) * (i * i) / 12;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    // thảm
    ctx.fillStyle = night ? "rgba(140,70,90,.5)" : "rgba(229,99,153,.4)";
    ctx.beginPath();
    ctx.moveTo(W * 0.24, groundY + (H - groundY) * 0.32);
    ctx.lineTo(W * 0.76, groundY + (H - groundY) * 0.32);
    ctx.lineTo(W * 0.86, H * 0.985); ctx.lineTo(W * 0.14, H * 0.985);
    ctx.closePath(); ctx.fill();
  }

  switch (cat) {
    case "newsroom": {
      // màn hình bản đồ lớn sau lưng
      const mx = W * 0.06, my = H * 0.07, mw = W * 0.88, mh = H * 0.42;
      ctx.fillStyle = "#0d1730";
      rr(ctx, mx - 8 * u, my - 8 * u, mw + 16 * u, mh + 16 * u, 18 * u); ctx.fill();
      const mg = ctx.createLinearGradient(mx, my, mx + mw, my + mh);
      mg.addColorStop(0, "#1d3a6e"); mg.addColorStop(1, "#27548f");
      ctx.fillStyle = mg;
      rr(ctx, mx, my, mw, mh, 12 * u); ctx.fill();
      ctx.save(); rr(ctx, mx, my, mw, mh, 12 * u); ctx.clip();
      // lưới tọa độ + lục địa chấm
      ctx.strokeStyle = "rgba(140,200,255,.22)"; ctx.lineWidth = 1.6 * u;
      for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(mx + mw * i / 8, my); ctx.lineTo(mx + mw * i / 8, my + mh); ctx.stroke(); }
      for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(mx, my + mh * i / 5); ctx.lineTo(mx + mw, my + mh * i / 5); ctx.stroke(); }
      ctx.fillStyle = "rgba(120,220,190,.85)";
      const blobs: [number, number, number][] = [
        [0.16, 0.3, 0.13], [0.24, 0.58, 0.08], [0.48, 0.26, 0.1], [0.52, 0.52, 0.11],
        [0.68, 0.3, 0.14], [0.8, 0.62, 0.07], [0.38, 0.2, 0.06],
      ];
      for (const [bx, by, br] of blobs) {
        for (let i = 0; i < 26; i++) {
          const a = hash(`map${bx}-${i}`) % 628 / 100;
          const d = (hash(`mapd${bx}-${i}`) % 100) / 100 * br;
          ctx.beginPath();
          ctx.arc(mx + (bx + Math.cos(a) * d) * mw, my + (by + Math.sin(a) * d * 1.4) * mh, 3.4 * u, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // điểm nóng nhấp nháy + vòng sóng
      const hx = mx + mw * 0.24, hy = my + mh * 0.42;
      const pulse = (t * 0.7) % 1;
      ctx.strokeStyle = `rgba(255,90,80,${1 - pulse})`; ctx.lineWidth = 3.4 * u;
      ctx.beginPath(); ctx.arc(hx, hy, (10 + pulse * 44) * u, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#ff5a50";
      ctx.beginPath(); ctx.arc(hx, hy, 9 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(hx, hy, 3.6 * u, 0, Math.PI * 2); ctx.fill();
      // thanh tin nóng
      ctx.fillStyle = "#d63a34";
      ctx.fillRect(mx, my + mh - 40 * u, mw * 0.34, 40 * u);
      ctx.fillStyle = "#fff"; ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(24 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText("TIN NÓNG", mx + mw * 0.17, my + mh - 13 * u);
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.fillRect(mx + mw * 0.34, my + mh - 40 * u, mw * 0.66, 40 * u);
      ctx.fillStyle = "#33415e"; ctx.textAlign = "left";
      ctx.font = `700 ${Math.round(21 * u)}px "Be Vietnam Pro", sans-serif`;
      const ticker = "  Cập nhật trực tiếp · Diễn biến mới nhất · Phản ứng quốc tế ·";
      const tw = ctx.measureText(ticker).width;
      const tx = mx + mw * 0.34 - ((t * 55 * u) % tw);
      ctx.fillText(ticker, tx, my + mh - 14 * u);
      ctx.fillText(ticker, tx + tw, my + mh - 14 * u);
      ctx.restore();
      // đèn studio hai bên + bàn dẫn
      for (const side of [0.05, 0.95]) {
        glow(ctx, W * side, H * 0.16, 90 * u, "rgba(190,220,255,.9)", 0.5);
        ctx.fillStyle = "#eaf4ff";
        rr(ctx, W * side - 16 * u, H * 0.16 - 26 * u, 32 * u, 52 * u, 8 * u); ctx.fill();
        ctx.strokeStyle = "#0d1730"; ctx.lineWidth = 3 * u; ctx.stroke();
      }
      const fg2 = ctx.createLinearGradient(0, groundY, 0, H);
      fg2.addColorStop(0, "#2c4470"); fg2.addColorStop(1, "#1a2a4d");
      ctx.fillStyle = fg2; ctx.fillRect(0, groundY, W, H - groundY);
      ctx.fillStyle = "rgba(140,200,255,.16)";
      ctx.beginPath(); ctx.ellipse(W / 2, groundY + (H - groundY) * 0.4, W * 0.42, (H - groundY) * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "port": {
      // mặt nước tiền cảnh
      const wy = H * 0.66;
      const wg = ctx.createLinearGradient(0, wy, 0, H);
      wg.addColorStop(0, night ? "#1d3a5f" : "#3fa7d6");
      wg.addColorStop(1, night ? "#12263f" : "#2b7fb8");
      ctx.fillStyle = wg; ctx.fillRect(0, wy, W, H - wy);
      // tàu lớn
      const shipX = W * 0.62 + Math.sin(t * 0.4) * 6 * u;
      ctx.fillStyle = night ? "#141e33" : "#33506e";
      ctx.beginPath();
      ctx.moveTo(shipX - W * 0.3, wy + 6 * u);
      ctx.lineTo(shipX + W * 0.3, wy + 6 * u);
      ctx.lineTo(shipX + W * 0.24, wy + H * 0.055);
      ctx.lineTo(shipX - W * 0.22, wy + H * 0.055);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#c0532f";
      ctx.fillRect(shipX - W * 0.3, wy, W * 0.6, 8 * u);
      const contColors = ["#b8543f", "#3f7d8c", "#c99a3f", "#5e7d4f", "#7a5aa0"];
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
        ctx.fillStyle = contColors[(r * 4 + c) % contColors.length] ?? "#888";
        ctx.globalAlpha = night ? 0.75 : 1;
        ctx.fillRect(shipX - W * 0.26 + c * W * 0.115, wy - (r + 1) * H * 0.038, W * 0.105, H * 0.034);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = night ? "#1d2a47" : "#e8eef4";
      ctx.fillRect(shipX + W * 0.2, wy - H * 0.11, W * 0.09, H * 0.11);
      ctx.fillStyle = night ? "#ffd98a" : "#5b8def";
      for (let i = 0; i < 3; i++) ctx.fillRect(shipX + W * 0.215 + i * W * 0.024, wy - H * 0.095, W * 0.016, H * 0.018);
      // cần cẩu cảng
      for (const cx of [W * 0.14, W * 0.4]) {
        ctx.strokeStyle = night ? "#101a30" : "#44546e";
        ctx.lineWidth = 11 * u; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(cx, wy); ctx.lineTo(cx, H * 0.3); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + W * 0.09, wy); ctx.lineTo(cx + W * 0.09, H * 0.3); ctx.stroke();
        ctx.lineWidth = 9 * u;
        ctx.beginPath(); ctx.moveTo(cx - W * 0.05, H * 0.3); ctx.lineTo(cx + W * 0.22, H * 0.26); ctx.stroke();
        ctx.lineWidth = 3.4 * u;
        const hookX = cx + W * 0.17 + Math.sin(t * 0.5 + cx) * 8 * u;
        ctx.beginPath(); ctx.moveTo(hookX, H * 0.27); ctx.lineTo(hookX, H * 0.44); ctx.stroke();
        ctx.fillStyle = "#b8543f";
        ctx.fillRect(hookX - W * 0.045, H * 0.44, W * 0.09, H * 0.035);
        if (night) {
          glow(ctx, cx + W * 0.045, H * 0.29, 70 * u, "rgba(255,205,110,.9)", 0.5);
          ctx.fillStyle = "#ffd98a";
          ctx.beginPath(); ctx.arc(cx + W * 0.045, H * 0.29, 7 * u, 0, Math.PI * 2); ctx.fill();
        }
      }
      // container xếp bãi trái
      for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
        ctx.fillStyle = contColors[(r + c * 2) % contColors.length] ?? "#888";
        ctx.globalAlpha = night ? 0.8 : 1;
        const bx = W * 0.03 + c * W * 0.14, by = wy - (r + 1) * H * 0.042;
        ctx.fillRect(bx, by, W * 0.13, H * 0.038);
        ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 2 * u;
        for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(bx + i * W * 0.026, by); ctx.lineTo(bx + i * W * 0.026, by + H * 0.038); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
      // phản chiếu ánh đèn trên nước
      for (let i = 0; i < 34; i++) {
        const rx = (hash(`refl${i}`) % 1000) / 1000 * W;
        const ry = wy + 14 * u + (hash(`refly${i}`) % 100) / 100 * (H - wy - 30 * u);
        const len = (18 + (hash(`refll${i}`) % 40)) * u * (0.7 + Math.sin(t * 2.4 + i * 1.3) * 0.3);
        ctx.strokeStyle = night ? "rgba(255,205,110,.5)" : "rgba(255,255,255,.55)";
        ctx.lineWidth = 3.4 * u; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(rx - len / 2, ry); ctx.lineTo(rx + len / 2, ry); ctx.stroke();
      }
      // khói xa
      if (night) {
        for (let i = 0; i < 5; i++) {
          const px = W * 0.82 + Math.sin(t * 0.6 + i) * 14 * u;
          const py = H * 0.34 - ((t * 16 * u + i * 34 * u) % (H * 0.2));
          ctx.fillStyle = "rgba(200,205,220,.16)";
          ctx.beginPath(); ctx.arc(px, py, (20 + i * 7) * u, 0, Math.PI * 2); ctx.fill();
        }
      }
      lampPost(ctx, W * 0.06, groundY, H * 0.34, u, night, t);
      break;
    }
    case "cafe": {
      // cửa kính lớn bên trái nhìn ra phố
      const wx = W * 0.05, wy2 = H * 0.09, ww = W * 0.4, wh = H * 0.44;
      const wg = ctx.createLinearGradient(0, wy2, 0, wy2 + wh);
      wg.addColorStop(0, night ? "#26355e" : "#bfe7ff");
      wg.addColorStop(1, night ? "#3a4a7d" : "#eaf7ff");
      ctx.fillStyle = wg;
      rr(ctx, wx, wy2, ww, wh, 14 * u); ctx.fill();
      ctx.save(); rr(ctx, wx, wy2, ww, wh, 14 * u); ctx.clip();
      buildingRow(ctx, ww * 1.6, wy2 + wh, H * 0.7, u * 0.7, night, "cafe", 0.8, pan - wx);
      ctx.fillStyle = "rgba(255,255,255,.2)";
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.15, wy2 + wh); ctx.lineTo(wx + ww * 0.45, wy2); ctx.lineTo(wx + ww * 0.62, wy2); ctx.lineTo(wx + ww * 0.32, wy2 + wh);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#7a4a26"; ctx.lineWidth = 9 * u;
      rr(ctx, wx, wy2, ww, wh, 14 * u); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy2); ctx.lineTo(wx + ww / 2, wy2 + wh); ctx.stroke();
      // quầy + kệ + bảng menu
      ctx.fillStyle = "#8a5a36";
      rr(ctx, W * 0.56, groundY - H * 0.17, W * 0.4, H * 0.17, 10 * u); ctx.fill();
      ctx.fillStyle = "#6e4525";
      ctx.fillRect(W * 0.56, groundY - H * 0.17, W * 0.4, 12 * u);
      ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 3 * u;
      for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(W * 0.56 + i * W * 0.08, groundY - H * 0.15); ctx.lineTo(W * 0.56 + i * W * 0.08, groundY - 8 * u); ctx.stroke(); }
      ctx.fillStyle = "#2e3a34";
      rr(ctx, W * 0.6, H * 0.1, W * 0.32, H * 0.2, 10 * u); ctx.fill();
      ctx.strokeStyle = "#c99a3f"; ctx.lineWidth = 4 * u; ctx.stroke();
      ctx.fillStyle = "#f5ead9"; ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(26 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText("MENU", W * 0.76, H * 0.1 + 38 * u);
      ctx.strokeStyle = "rgba(245,234,217,.7)"; ctx.lineWidth = 3 * u;
      for (let i = 0; i < 4; i++) {
        const ly = H * 0.1 + (62 + i * 30) * u;
        ctx.beginPath(); ctx.moveTo(W * 0.64, ly); ctx.lineTo(W * 0.8, ly); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W * 0.84, ly); ctx.lineTo(W * 0.88, ly); ctx.stroke();
      }
      // máy pha cà phê + tách trên quầy
      ctx.fillStyle = "#3c4048";
      rr(ctx, W * 0.62, groundY - H * 0.17 - 58 * u, 64 * u, 58 * u, 8 * u); ctx.fill();
      ctx.fillStyle = "#c0c8d2"; ctx.fillRect(W * 0.62 + 10 * u, groundY - H * 0.17 - 34 * u, 44 * u, 10 * u);
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.ellipse(W * 0.82, groundY - H * 0.17 - 8 * u, 24 * u, 10 * u, 0, 0, Math.PI); ctx.fill();
      ctx.strokeStyle = "rgba(140,140,140,.75)"; ctx.lineWidth = 3.6 * u;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        const sx2 = W * 0.82 + i * 11 * u;
        ctx.moveTo(sx2, groundY - H * 0.17 - 20 * u);
        ctx.quadraticCurveTo(sx2 + Math.sin(t * 3 + i) * 7 * u, groundY - H * 0.17 - 44 * u, sx2, groundY - H * 0.17 - 64 * u);
        ctx.stroke();
      }
      // đèn treo
      for (const lx of [0.24, 0.52, 0.8]) {
        ctx.strokeStyle = "#5b4632"; ctx.lineWidth = 3.4 * u;
        ctx.beginPath(); ctx.moveTo(W * lx, 0); ctx.lineTo(W * lx, H * 0.09); ctx.stroke();
        glow(ctx, W * lx, H * 0.13, 85 * u, "rgba(255,205,110,.9)", night ? 0.65 : 0.4);
        ctx.fillStyle = "#2e3a34";
        ctx.beginPath();
        ctx.moveTo(W * lx - 30 * u, H * 0.13); ctx.lineTo(W * lx + 30 * u, H * 0.13); ctx.lineTo(W * lx + 13 * u, H * 0.085); ctx.lineTo(W * lx - 13 * u, H * 0.085);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#ffd98a";
        ctx.beginPath(); ctx.arc(W * lx, H * 0.135, 10 * u, 0, Math.PI * 2); ctx.fill();
      }
      // bàn tròn + ghế + cây
      for (const tx of [0.16, 0.44]) {
        ctx.fillStyle = "rgba(0,0,0,.16)";
        ctx.beginPath(); ctx.ellipse(W * tx, groundY + 8 * u, 62 * u, 11 * u, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#a9743f";
        ctx.beginPath(); ctx.ellipse(W * tx, groundY - 66 * u, 58 * u, 15 * u, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#7a4a26";
        ctx.fillRect(W * tx - 6 * u, groundY - 62 * u, 12 * u, 62 * u);
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.ellipse(W * tx + 18 * u, groundY - 74 * u, 15 * u, 7 * u, 0, 0, Math.PI); ctx.fill();
        ctx.strokeStyle = "#6e4525"; ctx.lineWidth = 7 * u; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(W * tx - 74 * u, groundY - 92 * u); ctx.lineTo(W * tx - 74 * u, groundY); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W * tx - 74 * u, groundY - 44 * u); ctx.lineTo(W * tx - 44 * u, groundY - 44 * u); ctx.stroke();
      }
      tree(ctx, W * 0.93, groundY, H * 0.3, u * 0.8, night, 1);
      ctx.fillStyle = "#b8543f";
      ctx.beginPath();
      ctx.moveTo(W * 0.93 - 26 * u, groundY); ctx.lineTo(W * 0.93 + 26 * u, groundY);
      ctx.lineTo(W * 0.93 + 19 * u, groundY - 40 * u); ctx.lineTo(W * 0.93 - 19 * u, groundY - 40 * u);
      ctx.closePath(); ctx.fill();
      break;
    }
    case "room": case "kitchen": {
      // cửa sổ + vệt nắng / trăng
      const wx = W * 0.06, wy2 = H * 0.09, ww = W * 0.36, wh = H * 0.36;
      const wg = ctx.createLinearGradient(0, wy2, 0, wy2 + wh);
      wg.addColorStop(0, night ? "#1d2a52" : dusk ? "#ff9e6e" : "#a8dcff");
      wg.addColorStop(1, night ? "#3a4a7d" : dusk ? "#ffd9a8" : "#eaf7ff");
      ctx.fillStyle = wg;
      rr(ctx, wx, wy2, ww, wh, 14 * u); ctx.fill();
      ctx.save(); rr(ctx, wx, wy2, ww, wh, 14 * u); ctx.clip();
      ctx.fillStyle = night ? "#f5ead9" : "#ffd94d";
      ctx.beginPath(); ctx.arc(wx + ww * 0.72, wy2 + wh * 0.3, 24 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = night ? "#22392c" : "#6db653";
      ctx.beginPath(); ctx.ellipse(wx + ww * 0.2, wy2 + wh, ww * 0.55, wh * 0.3, 0, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(wx + ww * 0.85, wy2 + wh, ww * 0.45, wh * 0.24, 0, Math.PI, 0); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#8a5a36"; ctx.lineWidth = 9 * u;
      rr(ctx, wx, wy2, ww, wh, 14 * u); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy2); ctx.lineTo(wx + ww / 2, wy2 + wh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wx, wy2 + wh / 2); ctx.lineTo(wx + ww, wy2 + wh / 2); ctx.stroke();
      // rèm
      ctx.fillStyle = night ? "rgba(150,90,110,.85)" : "rgba(229,99,153,.75)";
      for (const side of [0, 1]) {
        ctx.beginPath();
        const rx = side ? wx + ww - 34 * u : wx;
        ctx.moveTo(rx, wy2); ctx.lineTo(rx + 34 * u, wy2);
        ctx.quadraticCurveTo(rx + (side ? 6 : 28) * u, wy2 + wh * 0.55, rx + (side ? 30 : 4) * u, wy2 + wh + 16 * u);
        ctx.lineTo(rx + (side ? 34 : 0), wy2 + wh + 16 * u);
        ctx.closePath(); ctx.fill();
      }
      if (!night) {
        ctx.fillStyle = "rgba(255,225,160,.22)";
        ctx.beginPath();
        ctx.moveTo(wx + ww * 0.2, wy2 + wh); ctx.lineTo(wx + ww, wy2 + wh * 0.4);
        ctx.lineTo(W * 0.78, groundY + (H - groundY) * 0.5); ctx.lineTo(W * 0.3, groundY + (H - groundY) * 0.5);
        ctx.closePath(); ctx.fill();
      }
      // tranh treo + kệ sách
      ctx.fillStyle = "#fff7e8";
      rr(ctx, W * 0.55, H * 0.12, W * 0.2, H * 0.16, 8 * u); ctx.fill();
      ctx.strokeStyle = "#8a5a36"; ctx.lineWidth = 6 * u; ctx.stroke();
      ctx.fillStyle = "#ff9e6e";
      ctx.beginPath(); ctx.arc(W * 0.65, H * 0.17, 20 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#57b368";
      ctx.beginPath(); ctx.ellipse(W * 0.65, H * 0.28, W * 0.09, H * 0.035, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = "#8a5a36";
      ctx.fillRect(W * 0.8, H * 0.3, W * 0.16, 9 * u);
      const bookColors = ["#e85d43", "#12876f", "#d9a441", "#5b8def", "#e56399"];
      bookColors.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(W * 0.805 + i * W * 0.028, H * 0.3 - (44 + (i % 3) * 8) * u, W * 0.022, (44 + (i % 3) * 8) * u);
      });
      // bàn + bát mì bốc khói + đèn bàn
      ctx.fillStyle = "rgba(0,0,0,.16)";
      ctx.beginPath(); ctx.ellipse(W * 0.72, groundY + 8 * u, W * 0.2, 12 * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#8a5a36";
      rr(ctx, W * 0.52, groundY - 74 * u, W * 0.4, 18 * u, 8 * u); ctx.fill();
      ctx.fillRect(W * 0.56, groundY - 56 * u, 14 * u, 56 * u);
      ctx.fillRect(W * 0.84, groundY - 56 * u, 14 * u, 56 * u);
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.ellipse(W * 0.7, groundY - 82 * u, 54 * u, 21 * u, 0, 0, Math.PI); ctx.fill();
      ctx.strokeStyle = "#d64545"; ctx.lineWidth = 4 * u;
      ctx.beginPath(); ctx.ellipse(W * 0.7, groundY - 82 * u, 54 * u, 12 * u, 0, 0, Math.PI); ctx.stroke();
      ctx.strokeStyle = "rgba(140,140,140,.75)"; ctx.lineWidth = 4 * u;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        const sx2 = W * 0.7 + i * 22 * u;
        ctx.moveTo(sx2, groundY - 98 * u);
        ctx.quadraticCurveTo(sx2 + Math.sin(t * 3 + i) * 10 * u, groundY - 128 * u, sx2, groundY - 154 * u);
        ctx.stroke();
      }
      glow(ctx, W * 0.88, groundY - 128 * u, 80 * u, "rgba(255,205,110,.9)", night ? 0.65 : 0.3);
      ctx.strokeStyle = "#5b4632"; ctx.lineWidth = 6 * u;
      ctx.beginPath(); ctx.moveTo(W * 0.88, groundY - 74 * u); ctx.lineTo(W * 0.88, groundY - 118 * u); ctx.stroke();
      ctx.fillStyle = "#f2b544";
      ctx.beginPath();
      ctx.moveTo(W * 0.88 - 30 * u, groundY - 112 * u); ctx.lineTo(W * 0.88 + 30 * u, groundY - 112 * u);
      ctx.lineTo(W * 0.88 + 17 * u, groundY - 146 * u); ctx.lineTo(W * 0.88 - 17 * u, groundY - 146 * u);
      ctx.closePath(); ctx.fill();
      if (cat === "kitchen") {
        ctx.fillStyle = "#c0c8d2";
        rr(ctx, W * 0.05, groundY - H * 0.2, W * 0.14, H * 0.2, 10 * u); ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,.2)"; ctx.lineWidth = 3 * u;
        ctx.beginPath(); ctx.moveTo(W * 0.05, groundY - H * 0.13); ctx.lineTo(W * 0.19, groundY - H * 0.13); ctx.stroke();
      }
      break;
    }
    case "yard": case "house": case "village": {
      // nhà mái ngói
      const hx = W * 0.04, hw2 = W * 0.46, hy = H * 0.44;
      ctx.fillStyle = night ? "#e8dcc4" : "#fff2dd";
      ctx.fillRect(hx, hy, hw2, groundY - hy);
      ctx.fillStyle = "rgba(0,0,0,.1)";
      ctx.fillRect(hx + hw2 * 0.72, hy, hw2 * 0.28, groundY - hy);
      ctx.fillStyle = "#b8543f";
      ctx.beginPath();
      ctx.moveTo(hx - W * 0.04, hy + 8 * u); ctx.lineTo(hx + hw2 / 2, H * 0.28); ctx.lineTo(hx + hw2 + W * 0.04, hy + 8 * u);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(90,40,25,.45)"; ctx.lineWidth = 3 * u;
      for (let i = 1; i < 5; i++) {
        const ry = H * 0.28 + (hy + 8 * u - H * 0.28) * i / 5;
        const inset = (hw2 / 2 + W * 0.04) * (1 - i / 5);
        ctx.beginPath(); ctx.moveTo(hx + hw2 / 2 - inset, ry); ctx.lineTo(hx + hw2 / 2 + inset, ry); ctx.stroke();
      }
      ctx.fillStyle = "#7a4a26";
      rr(ctx, hx + hw2 * 0.38, H * 0.58, hw2 * 0.24, groundY - H * 0.58, 8 * u); ctx.fill();
      ctx.fillStyle = "#f2b544";
      ctx.beginPath(); ctx.arc(hx + hw2 * 0.56, H * 0.7, 5 * u, 0, Math.PI * 2); ctx.fill();
      for (const wxr of [0.1, 0.72]) {
        ctx.fillStyle = night ? "#ffd98a" : "#bfe7ff";
        if (night) glow(ctx, hx + hw2 * (wxr + 0.09), H * 0.55, 60 * u, "rgba(255,205,110,.9)", 0.5);
        rr(ctx, hx + hw2 * wxr, H * 0.5, hw2 * 0.18, H * 0.1, 6 * u); ctx.fill();
        ctx.strokeStyle = "#8a5a36"; ctx.lineWidth = 5 * u; ctx.stroke();
      }
      // hàng rào + giếng + cây + bụi hoa
      ctx.fillStyle = night ? "#4a3826" : "#a9743f";
      for (let i = 0; i < 9; i++) {
        const fx = W * 0.56 + i * W * 0.05;
        ctx.fillRect(fx, groundY - 74 * u, 10 * u, 74 * u);
        ctx.beginPath();
        ctx.moveTo(fx, groundY - 74 * u); ctx.lineTo(fx + 5 * u, groundY - 88 * u); ctx.lineTo(fx + 10 * u, groundY - 74 * u);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillRect(W * 0.56, groundY - 58 * u, W * 0.42, 9 * u);
      ctx.fillRect(W * 0.56, groundY - 28 * u, W * 0.42, 9 * u);
      tree(ctx, W * 0.86, groundY, H * 0.44, u, night);
      tree(ctx, W * 0.62, groundY, H * 0.3, u * 0.85, night, 2);
      // giếng
      ctx.fillStyle = night ? "#5a5148" : "#9a8f80";
      rr(ctx, W * 0.06, groundY - 52 * u, 84 * u, 52 * u, 10 * u); ctx.fill();
      ctx.fillStyle = "#2b3a4a";
      ctx.beginPath(); ctx.ellipse(W * 0.06 + 42 * u, groundY - 52 * u, 36 * u, 11 * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#6b4429"; ctx.lineWidth = 7 * u;
      ctx.beginPath(); ctx.moveTo(W * 0.06 + 8 * u, groundY - 52 * u); ctx.lineTo(W * 0.06 + 8 * u, groundY - 118 * u); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(W * 0.06 + 76 * u, groundY - 52 * u); ctx.lineTo(W * 0.06 + 76 * u, groundY - 118 * u); ctx.stroke();
      ctx.fillStyle = "#b8543f";
      ctx.beginPath();
      ctx.moveTo(W * 0.06 - 8 * u, groundY - 112 * u); ctx.lineTo(W * 0.06 + 42 * u, groundY - 146 * u); ctx.lineTo(W * 0.06 + 92 * u, groundY - 112 * u);
      ctx.closePath(); ctx.fill();
      // lối đi phối cảnh + hoa
      ctx.fillStyle = night ? "#4d4438" : "#e3cf9f";
      ctx.beginPath();
      ctx.moveTo(W * 0.42, H); ctx.lineTo(W * 0.5, groundY); ctx.lineTo(W * 0.6, groundY); ctx.lineTo(W * 0.74, H);
      ctx.closePath(); ctx.fill();
      for (let i = 0; i < 22; i++) {
        const fx = (hash(`fl${i}`) % 1000) / 1000 * W;
        const fy = groundY + 16 * u + (hash(`fly${i}`) % 100) / 100 * (H - groundY - 26 * u);
        ctx.fillStyle = ["#e56399", "#ffd94d", "#fff", "#ff8fab"][i % 4] ?? "#fff";
        ctx.beginPath(); ctx.arc(fx, fy, 4.4 * u, 0, Math.PI * 2); ctx.fill();
      }
      if (cat === "village") lampPost(ctx, W * 0.52, groundY, H * 0.3, u, night, t);
      break;
    }
    case "market": {
      for (let i = 0; i < 3; i++) {
        const x = W * (0.03 + i * 0.33) + pan * (i - 1) * 0.4;
        const awn = ["#e85d43", "#d9a441", "#12876f"][i] ?? "#e85d43";
        ctx.fillStyle = "rgba(0,0,0,.15)";
        ctx.beginPath(); ctx.ellipse(x + W * 0.15, groundY + 8 * u, W * 0.16, 11 * u, 0, 0, Math.PI * 2); ctx.fill();
        // mái che sọc
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x, H * 0.46); ctx.lineTo(x + W * 0.15, H * 0.35); ctx.lineTo(x + W * 0.3, H * 0.46);
        ctx.lineTo(x + W * 0.28, H * 0.5); ctx.lineTo(x + W * 0.02, H * 0.5);
        ctx.closePath(); ctx.clip();
        ctx.fillStyle = awn; ctx.fillRect(x, H * 0.34, W * 0.3, H * 0.17);
        ctx.fillStyle = "rgba(255,255,255,.75)";
        for (let sIdx = 0; sIdx < 5; sIdx += 2) ctx.fillRect(x + sIdx * W * 0.06, H * 0.34, W * 0.03, H * 0.17);
        ctx.restore();
        ctx.strokeStyle = "#6b4429"; ctx.lineWidth = 7 * u;
        ctx.beginPath(); ctx.moveTo(x + 12 * u, H * 0.5); ctx.lineTo(x + 12 * u, groundY); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + W * 0.3 - 12 * u, H * 0.5); ctx.lineTo(x + W * 0.3 - 12 * u, groundY); ctx.stroke();
        ctx.fillStyle = "#a9743f";
        ctx.fillRect(x + 8 * u, H * 0.6, W * 0.27, 16 * u);
        ctx.fillRect(x + 8 * u, H * 0.6, W * 0.27, groundY - H * 0.6);
        ctx.fillStyle = "rgba(0,0,0,.14)";
        ctx.fillRect(x + 8 * u, H * 0.6, W * 0.27, groundY - H * 0.6);
        for (let j = 0; j < 6; j++) {
          ctx.fillStyle = ["#e63946", "#f2b544", "#7bc950", "#ff8fab", "#5b8def", "#ff9e6e"][(j + i) % 6] ?? "#fff";
          ctx.beginPath(); ctx.arc(x + (34 + j * 38) * u, H * 0.585 - (j % 2) * 12 * u, 16 * u, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,.4)";
          ctx.beginPath(); ctx.arc(x + (28 + j * 38) * u, H * 0.578 - (j % 2) * 12 * u, 5 * u, 0, Math.PI * 2); ctx.fill();
        }
      }
      // dây đèn
      ctx.strokeStyle = "rgba(60,50,40,.6)"; ctx.lineWidth = 2.6 * u;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.16); ctx.quadraticCurveTo(W / 2, H * 0.26, W, H * 0.16);
      ctx.stroke();
      for (let i = 0; i <= 12; i++) {
        const lx = W * i / 12;
        const ly = H * 0.16 + Math.sin(i / 12 * Math.PI) * H * 0.05 + 10 * u;
        if (night) glow(ctx, lx, ly, 34 * u, "rgba(255,205,110,.9)", 0.55);
        ctx.fillStyle = ["#ffd98a", "#ff8fab", "#7fd4ff"][i % 3] ?? "#ffd98a";
        ctx.beginPath(); ctx.arc(lx, ly, 7 * u, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case "river": case "sea": {
      const wy = H * 0.58;
      const wg = ctx.createLinearGradient(0, wy, 0, H);
      wg.addColorStop(0, night ? "#1d3a5f" : "#4db3e0");
      wg.addColorStop(1, night ? "#12263f" : "#2b7fb8");
      ctx.fillStyle = wg; ctx.fillRect(0, wy, W, H - wy);
      // bờ xa + cây
      ctx.fillStyle = night ? "#22392c" : "#5da34a";
      ctx.fillRect(0, wy - 10 * u, W, 12 * u);
      tree(ctx, W * 0.1, wy - 6 * u, H * 0.24, u * 0.8, night);
      tree(ctx, W * 0.88, wy - 6 * u, H * 0.28, u * 0.9, night, 1);
      // sóng nhiều lớp
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = `rgba(255,255,255,${0.65 - i * 0.08})`;
        ctx.lineWidth = (4.4 - i * 0.4) * u; ctx.lineCap = "round";
        ctx.beginPath();
        const y = wy + H * (0.05 + i * 0.055);
        for (let x = 0; x <= W; x += 26) {
          const yy = y + Math.sin(x / 64 + t * (1.6 + i * 0.3) + i * 1.4) * 5 * u;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      // phản chiếu trăng/mặt trời
      for (let i = 0; i < 16; i++) {
        const ry = wy + 18 * u + i * (H - wy) / 17;
        const len = (26 + i * 7) * u * (0.75 + Math.sin(t * 2.6 + i) * 0.25);
        ctx.strokeStyle = night ? "rgba(245,234,217,.55)" : "rgba(255,217,77,.6)";
        ctx.lineWidth = 4 * u;
        ctx.beginPath(); ctx.moveTo(W * 0.8 - len / 2, ry); ctx.lineTo(W * 0.8 + len / 2, ry); ctx.stroke();
      }
      // thuyền
      const bx = W * 0.64 + Math.sin(t * 0.6) * 14 * u;
      const by = wy + Math.sin(t * 1.8) * 5 * u;
      ctx.fillStyle = "rgba(0,0,0,.2)";
      ctx.beginPath(); ctx.ellipse(bx, by + H * 0.075, 96 * u, 11 * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#8a5a36";
      ctx.beginPath();
      ctx.moveTo(bx - 96 * u, by); ctx.lineTo(bx + 96 * u, by);
      ctx.lineTo(bx + 58 * u, by + H * 0.06); ctx.lineTo(bx - 58 * u, by + H * 0.06);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#c0532f"; ctx.fillRect(bx - 96 * u, by - 7 * u, 192 * u, 9 * u);
      ctx.strokeStyle = "#6b4429"; ctx.lineWidth = 6 * u;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by - H * 0.19); ctx.stroke();
      ctx.fillStyle = night ? "#e8dcc4" : "#fff7e8";
      ctx.beginPath();
      ctx.moveTo(bx + 4 * u, by - H * 0.185); ctx.lineTo(bx + 4 * u, by - 8 * u); ctx.lineTo(bx + 70 * u, by - 8 * u);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#e85d43";
      ctx.beginPath();
      ctx.moveTo(bx - 4 * u, by - H * 0.16); ctx.lineTo(bx - 4 * u, by - 8 * u); ctx.lineTo(bx - 52 * u, by - 8 * u);
      ctx.closePath(); ctx.fill();
      // cỏ lau tiền cảnh
      ctx.strokeStyle = night ? "#2e5c3e" : "#4d9e57"; ctx.lineWidth = 4.4 * u; ctx.lineCap = "round";
      for (let i = 0; i < 14; i++) {
        const gx = (i / 13) * W + Math.sin(t * 1.7 + i) * 5 * u;
        ctx.beginPath();
        ctx.moveTo(gx, H);
        ctx.quadraticCurveTo(gx + 8 * u, H - 52 * u, gx + Math.sin(t * 2 + i * 1.3) * 16 * u, H - 92 * u);
        ctx.stroke();
      }
      break;
    }
    case "forest": case "park": {
      // cây xa mờ, cây gần rõ (chiều sâu)
      for (let i = 0; i < 7; i++) {
        tree(ctx, W * (0.04 + i * 0.16) + pan * 0.5, groundY - H * 0.05, H * 0.34, u * 0.8, night, i);
      }
      ctx.fillStyle = night ? "#3d362c" : "#e3cf9f";
      ctx.beginPath();
      ctx.moveTo(W * 0.36, H); ctx.lineTo(W * 0.47, groundY - H * 0.04);
      ctx.lineTo(W * 0.55, groundY - H * 0.04); ctx.lineTo(W * 0.7, H);
      ctx.closePath(); ctx.fill();
      tree(ctx, W * 0.08, groundY + 10 * u, H * 0.52, u * 1.15, night, 1);
      tree(ctx, W * 0.94, groundY + 10 * u, H * 0.48, u * 1.05, night, 2);
      if (cat === "park") {
        lampPost(ctx, W * 0.3, groundY, H * 0.32, u, night, t);
        // ghế đá
        ctx.fillStyle = night ? "#4a3826" : "#a9743f";
        ctx.fillRect(W * 0.66, groundY - 52 * u, 120 * u, 12 * u);
        ctx.fillRect(W * 0.66, groundY - 88 * u, 120 * u, 11 * u);
        ctx.fillRect(W * 0.68, groundY - 40 * u, 11 * u, 40 * u);
        ctx.fillRect(W * 0.66 + 98 * u, groundY - 40 * u, 11 * u, 40 * u);
      }
      // bụi cỏ + hoa
      for (let i = 0; i < 26; i++) {
        const gx = (hash(`gr${i}`) % 1000) / 1000 * W;
        const gy = groundY + 14 * u + (hash(`gry${i}`) % 100) / 100 * (H - groundY - 20 * u);
        ctx.strokeStyle = night ? "#2e5c3e" : "#4d9e57"; ctx.lineWidth = 3.4 * u; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 6 * u, gy - 16 * u); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + 6 * u, gy - 18 * u); ctx.stroke();
      }
      break;
    }
    case "city": case "street": {
      buildingRow(ctx, W, groundY, H, u, night, "near", 1, -pan * 0.5);
      // biển hiệu không thương hiệu
      const signColors = ["#e85d43", "#12876f", "#d9a441", "#5b8def"];
      for (let i = 0; i < 4; i++) {
        const sx2 = W * (0.08 + i * 0.24);
        ctx.fillStyle = signColors[i] ?? "#888";
        ctx.globalAlpha = night ? 0.95 : 0.9;
        rr(ctx, sx2, groundY - H * 0.24, W * 0.13, 34 * u, 8 * u); ctx.fill();
        ctx.globalAlpha = 1;
        if (night) glow(ctx, sx2 + W * 0.065, groundY - H * 0.24 + 17 * u, 60 * u, "rgba(255,220,170,.8)", 0.35);
        ctx.fillStyle = "rgba(255,255,255,.9)";
        ctx.fillRect(sx2 + 14 * u, groundY - H * 0.24 + 13 * u, W * 0.13 - 28 * u, 8 * u);
      }
      // vỉa hè + đường phối cảnh
      ctx.fillStyle = night ? "#39415a" : "#b9c0cc";
      ctx.fillRect(0, groundY, W, (H - groundY) * 0.34);
      ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 2.6 * u;
      for (let i = 0; i < 8; i++) {
        ctx.beginPath(); ctx.moveTo(W * i / 7, groundY); ctx.lineTo(W * i / 7 - 24 * u, groundY + (H - groundY) * 0.34); ctx.stroke();
      }
      const roadY = groundY + (H - groundY) * 0.34;
      ctx.fillStyle = night ? "#232839" : "#565e6e";
      ctx.fillRect(0, roadY, W, H - roadY);
      ctx.fillStyle = "#ffd94d";
      for (let i = 0; i < 6; i++) {
        const lx = ((i * W * 0.22 - t * 60 * u) % (W * 1.3) + W * 1.3) % (W * 1.3) - W * 0.15;
        ctx.fillRect(lx, roadY + (H - roadY) * 0.46, W * 0.1, 8 * u);
      }
      // xe chạy ngang
      const carX = ((t * 90 * u) % (W * 1.5)) - W * 0.25;
      const carY = roadY + (H - roadY) * 0.62;
      ctx.fillStyle = "rgba(0,0,0,.3)";
      ctx.beginPath(); ctx.ellipse(carX + 80 * u, carY + 34 * u, 92 * u, 10 * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = night ? "#7a3a4a" : "#c0532f";
      rr(ctx, carX, carY - 26 * u, 170 * u, 48 * u, 16 * u); ctx.fill();
      rr(ctx, carX + 34 * u, carY - 58 * u, 96 * u, 42 * u, 14 * u); ctx.fill();
      ctx.fillStyle = night ? "#ffd98a" : "#bfe7ff";
      rr(ctx, carX + 44 * u, carY - 52 * u, 36 * u, 30 * u, 7 * u); ctx.fill();
      rr(ctx, carX + 88 * u, carY - 52 * u, 34 * u, 30 * u, 7 * u); ctx.fill();
      ctx.fillStyle = "#1c1c22";
      for (const wxr of [34, 132]) {
        ctx.beginPath(); ctx.arc(carX + wxr * u, carY + 22 * u, 19 * u, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#c0c8d2";
        ctx.beginPath(); ctx.arc(carX + wxr * u, carY + 22 * u, 8 * u, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#1c1c22";
      }
      if (night) glow(ctx, carX + 176 * u, carY - 4 * u, 60 * u, "rgba(255,230,170,.95)", 0.6);
      lampPost(ctx, W * 0.1, groundY + 6 * u, H * 0.36, u, night, t);
      lampPost(ctx, W * 0.78, groundY + 6 * u, H * 0.36, u, night, t);
      tree(ctx, W * 0.46, groundY + 6 * u, H * 0.3, u * 0.85, night, 1);
      break;
    }
    case "airport": {
      // tường kính nhìn ra đường băng
      const wx = W * 0.04, wy2 = H * 0.08, ww = W * 0.92, wh = H * 0.46;
      const wg = ctx.createLinearGradient(0, wy2, 0, wy2 + wh);
      wg.addColorStop(0, night ? "#1d2a52" : "#a8dcff");
      wg.addColorStop(1, night ? "#3a4a7d" : "#eaf7ff");
      ctx.fillStyle = wg;
      rr(ctx, wx, wy2, ww, wh, 16 * u); ctx.fill();
      ctx.save(); rr(ctx, wx, wy2, ww, wh, 16 * u); ctx.clip();
      ctx.fillStyle = night ? "#2c3247" : "#8b93a3";
      ctx.fillRect(wx, wy2 + wh * 0.72, ww, wh * 0.28);
      ctx.fillStyle = "#ffd94d";
      for (let i = 0; i < 7; i++) ctx.fillRect(wx + i * ww * 0.16, wy2 + wh * 0.85, ww * 0.08, 6 * u);
      // máy bay cất cánh
      const px = ((t * 70 * u) % (W * 1.6)) - W * 0.3;
      const py = wy2 + wh * 0.42 - Math.max(0, px - W * 0.3) * 0.12;
      ctx.save(); ctx.translate(px, py); ctx.rotate(-0.1);
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.ellipse(0, 0, 104 * u, 20 * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#5b8def";
      ctx.beginPath(); ctx.moveTo(-16 * u, -4 * u); ctx.lineTo(-58 * u, -52 * u); ctx.lineTo(-28 * u, -54 * u); ctx.lineTo(24 * u, -6 * u); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-88 * u, -6 * u); ctx.lineTo(-116 * u, -42 * u); ctx.lineTo(-92 * u, -44 * u); ctx.lineTo(-66 * u, -8 * u); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#33415e";
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc((-52 + i * 19) * u, -5 * u, 5 * u, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,.18)";
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.2, wy2 + wh); ctx.lineTo(wx + ww * 0.5, wy2); ctx.lineTo(wx + ww * 0.66, wy2); ctx.lineTo(wx + ww * 0.36, wy2 + wh);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#7fb2cc"; ctx.lineWidth = 7 * u;
      rr(ctx, wx, wy2, ww, wh, 16 * u); ctx.stroke();
      for (let i = 1; i < 6; i++) {
        ctx.beginPath(); ctx.moveTo(wx + i * ww / 6, wy2); ctx.lineTo(wx + i * ww / 6, wy2 + wh); ctx.stroke();
      }
      // bảng chỉ dẫn + hàng ghế
      ctx.fillStyle = "#1d3a6e";
      rr(ctx, W * 0.34, H * 0.58, W * 0.32, 44 * u, 10 * u); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(25 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText("✈  CỬA RA  →", W / 2, H * 0.58 + 30 * u);
      for (let i = 0; i < 4; i++) {
        const sx2 = W * (0.08 + i * 0.13);
        ctx.fillStyle = "#3a6ea5";
        rr(ctx, sx2, groundY - 58 * u, 62 * u, 44 * u, 10 * u); ctx.fill();
        ctx.fillStyle = "#2c4a7c";
        ctx.fillRect(sx2 + 6 * u, groundY - 14 * u, 50 * u, 14 * u);
      }
      tree(ctx, W * 0.92, groundY, H * 0.26, u * 0.75, night, 2);
      break;
    }
    case "train": {
      // cửa sổ tàu: cảnh đêm chạy qua
      const wx = W * 0.44, wy2 = H * 0.09, ww = W * 0.5, wh = H * 0.4;
      const wg = ctx.createLinearGradient(0, wy2, 0, wy2 + wh);
      wg.addColorStop(0, "#101a3d"); wg.addColorStop(1, "#3a4a7d");
      ctx.fillStyle = wg;
      rr(ctx, wx, wy2, ww, wh, 20 * u); ctx.fill();
      ctx.save(); rr(ctx, wx, wy2, ww, wh, 20 * u); ctx.clip();
      ctx.fillStyle = "#f5ead9";
      ctx.beginPath(); ctx.arc(wx + ww * 0.78, wy2 + wh * 0.24, 22 * u, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = "rgba(255,255,255,.85)";
        ctx.fillRect(wx + (hash(`ts${i}`) % 100) / 100 * ww, wy2 + (hash(`tsy${i}`) % 55) / 100 * wh, 3 * u, 3 * u);
      }
      // nhà/đèn lướt qua
      for (let i = 0; i < 5; i++) {
        const hx2 = wx + (((i * ww * 0.3 - t * 130 * u) % (ww * 1.4) + ww * 1.4) % (ww * 1.4)) - ww * 0.2;
        ctx.fillStyle = "#1b2748";
        ctx.fillRect(hx2, wy2 + wh * 0.52, ww * 0.17, wh * 0.48);
        ctx.fillStyle = "#ffd98a";
        for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
          if ((hash(`tw${i}${r}${c}`) % 3) !== 0) ctx.fillRect(hx2 + 12 * u + c * 30 * u, wy2 + wh * 0.58 + r * 34 * u, 16 * u, 20 * u);
        }
      }
      ctx.fillStyle = "rgba(255,255,255,.14)";
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.15, wy2 + wh); ctx.lineTo(wx + ww * 0.45, wy2); ctx.lineTo(wx + ww * 0.6, wy2); ctx.lineTo(wx + ww * 0.3, wy2 + wh);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#8a5a36"; ctx.lineWidth = 10 * u;
      rr(ctx, wx, wy2, ww, wh, 20 * u); ctx.stroke();
      // tay vịn + ghế dài
      ctx.strokeStyle = "#c0c8d2"; ctx.lineWidth = 7 * u; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(W * 0.04, H * 0.14); ctx.lineTo(W * 0.4, H * 0.14); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const hx2 = W * (0.1 + i * 0.12);
        ctx.lineWidth = 4 * u;
        ctx.beginPath(); ctx.moveTo(hx2, H * 0.14); ctx.lineTo(hx2, H * 0.2); ctx.stroke();
        ctx.beginPath(); ctx.arc(hx2, H * 0.225, 15 * u, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = "#7a3a4a";
      rr(ctx, W * 0.04, groundY - 84 * u, W * 0.92, 84 * u, 16 * u); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.14)";
      ctx.fillRect(W * 0.04, groundY - 84 * u, W * 0.92, 16 * u);
      ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 3 * u;
      for (let i = 1; i < 5; i++) {
        ctx.beginPath(); ctx.moveTo(W * 0.04 + i * W * 0.184, groundY - 84 * u); ctx.lineTo(W * 0.04 + i * W * 0.184, groundY); ctx.stroke();
      }
      glow(ctx, W * 0.2, H * 0.08, 110 * u, "rgba(255,225,180,.9)", 0.45);
      break;
    }
    case "factory": case "office": case "school": case "hospital": {
      // cửa sổ chớp + bảng/biển
      const wx = W * 0.05, wy2 = H * 0.1, ww = W * 0.34, wh = H * 0.34;
      ctx.fillStyle = night ? "#26355e" : "#cdeffd";
      rr(ctx, wx, wy2, ww, wh, 12 * u); ctx.fill();
      ctx.strokeStyle = "#8a9ab0"; ctx.lineWidth = 7 * u; ctx.stroke();
      ctx.strokeStyle = "rgba(120,140,165,.6)"; ctx.lineWidth = 3.4 * u;
      for (let i = 1; i < 7; i++) {
        ctx.beginPath(); ctx.moveTo(wx + 8 * u, wy2 + wh * i / 7); ctx.lineTo(wx + ww - 8 * u, wy2 + wh * i / 7); ctx.stroke();
      }
      if (night) glow(ctx, wx + ww / 2, wy2 + wh / 2, 90 * u, "rgba(190,220,255,.8)", 0.35);
      const label = cat === "factory" ? "XƯỞNG" : cat === "office" ? "VĂN PHÒNG" : cat === "school" ? "TRƯỜNG HỌC" : "BỆNH VIỆN";
      const accent = cat === "hospital" ? "#e63946" : "#5b8def";
      ctx.fillStyle = "rgba(255,255,255,.92)";
      rr(ctx, W * 0.52, H * 0.1, W * 0.42, H * 0.17, 14 * u); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 5 * u; ctx.stroke();
      if (cat === "school" || cat === "office") {
        // bảng viết / biểu đồ
        ctx.strokeStyle = "rgba(70,90,120,.65)"; ctx.lineWidth = 3.4 * u; ctx.lineCap = "round";
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(W * 0.56, H * 0.1 + (34 + i * 30) * u);
          ctx.lineTo(W * (0.56 + 0.2 - i * 0.04), H * 0.1 + (34 + i * 30) * u);
          ctx.stroke();
        }
        ctx.strokeStyle = "#e85d43"; ctx.lineWidth = 4.4 * u;
        ctx.beginPath();
        ctx.moveTo(W * 0.8, H * 0.1 + 92 * u);
        ctx.lineTo(W * 0.84, H * 0.1 + 62 * u);
        ctx.lineTo(W * 0.87, H * 0.1 + 74 * u);
        ctx.lineTo(W * 0.91, H * 0.1 + 34 * u);
        ctx.stroke();
      } else {
        ctx.fillStyle = accent; ctx.textAlign = "center";
        ctx.font = `800 ${Math.round(38 * u)}px "Be Vietnam Pro", sans-serif`;
        ctx.fillText(cat === "hospital" ? "✚ " + label : label, W * 0.73, H * 0.1 + H * 0.1);
      }
      // đồng hồ tường
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(W * 0.46, H * 0.16, 30 * u, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#5b4632"; ctx.lineWidth = 5 * u; ctx.stroke();
      ctx.strokeStyle = "#2b2118"; ctx.lineWidth = 4 * u; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(W * 0.46, H * 0.16); ctx.lineTo(W * 0.46 + 13 * u, H * 0.16 - 12 * u); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(W * 0.46, H * 0.16); ctx.lineTo(W * 0.46 - 4 * u, H * 0.16 - 20 * u); ctx.stroke();
      // bàn làm việc + máy tính / giường bệnh / máy móc
      ctx.fillStyle = "rgba(0,0,0,.15)";
      ctx.beginPath(); ctx.ellipse(W * 0.72, groundY + 8 * u, W * 0.24, 12 * u, 0, 0, Math.PI * 2); ctx.fill();
      if (cat === "hospital") {
        ctx.fillStyle = "#eef3f8";
        rr(ctx, W * 0.5, groundY - 66 * u, W * 0.44, 40 * u, 12 * u); ctx.fill();
        ctx.fillStyle = "#7fd4c8";
        rr(ctx, W * 0.5, groundY - 52 * u, W * 0.44, 26 * u, 10 * u); ctx.fill();
        ctx.fillStyle = "#fff";
        rr(ctx, W * 0.52, groundY - 84 * u, 74 * u, 34 * u, 12 * u); ctx.fill();
        ctx.strokeStyle = "#8a9ab0"; ctx.lineWidth = 6 * u;
        ctx.beginPath(); ctx.moveTo(W * 0.54, groundY - 26 * u); ctx.lineTo(W * 0.54, groundY); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W * 0.9, groundY - 26 * u); ctx.lineTo(W * 0.9, groundY); ctx.stroke();
      } else if (cat === "factory") {
        ctx.fillStyle = "#5b6b7d";
        rr(ctx, W * 0.56, groundY - H * 0.22, W * 0.34, H * 0.22, 12 * u); ctx.fill();
        ctx.fillStyle = "#33415e";
        rr(ctx, W * 0.6, groundY - H * 0.19, W * 0.16, H * 0.1, 8 * u); ctx.fill();
        ctx.fillStyle = "#7fd4ff";
        ctx.fillRect(W * 0.615, groundY - H * 0.175, W * 0.13, 8 * u);
        ctx.fillRect(W * 0.615, groundY - H * 0.145, W * 0.09, 8 * u);
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = ["#e63946", "#f2b544", "#2ec4a6"][i] ?? "#fff";
          ctx.beginPath(); ctx.arc(W * 0.82 + i * 30 * u, groundY - H * 0.16, 9 * u, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#44546e";
        ctx.fillRect(W * 0.5, groundY - 26 * u, W * 0.46, 16 * u);
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = "#2b2118";
          ctx.beginPath(); ctx.arc(W * 0.53 + i * W * 0.075, groundY - 18 * u, 9 * u, 0, Math.PI * 2); ctx.fill();
        }
        const bx = W * 0.5 + ((t * 46 * u) % (W * 0.4));
        ctx.fillStyle = "#c99a3f";
        ctx.fillRect(bx, groundY - 62 * u, 44 * u, 36 * u);
        ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = 3 * u; ctx.strokeRect(bx, groundY - 62 * u, 44 * u, 36 * u);
      } else {
        ctx.fillStyle = "#8a5a36";
        rr(ctx, W * 0.5, groundY - 70 * u, W * 0.44, 17 * u, 8 * u); ctx.fill();
        ctx.fillRect(W * 0.54, groundY - 53 * u, 14 * u, 53 * u);
        ctx.fillRect(W * 0.86, groundY - 53 * u, 14 * u, 53 * u);
        ctx.fillStyle = "#1c2436";
        rr(ctx, W * 0.62, groundY - 148 * u, 104 * u, 72 * u, 8 * u); ctx.fill();
        ctx.fillStyle = "#bfe7ff";
        rr(ctx, W * 0.62 + 7 * u, groundY - 141 * u, 90 * u, 58 * u, 5 * u); ctx.fill();
        ctx.strokeStyle = "#5b8def"; ctx.lineWidth = 3.4 * u;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(W * 0.62 + 16 * u, groundY - (124 - i * 16) * u);
          ctx.lineTo(W * 0.62 + (66 - i * 12) * u, groundY - (124 - i * 16) * u);
          ctx.stroke();
        }
        ctx.fillStyle = "#3c4048";
        ctx.fillRect(W * 0.62 + 40 * u, groundY - 76 * u, 24 * u, 8 * u);
        ctx.fillStyle = "#fff";
        rr(ctx, W * 0.52, groundY - 92 * u, 52 * u, 20 * u, 4 * u); ctx.fill();
      }
      tree(ctx, W * 0.12, groundY, H * 0.24, u * 0.7, night, 1);
      break;
    }
    default:
      break;
  }
  ctx.restore();

  // hạt bụi / đom đóm + sương nhẹ chân trời
  particles(ctx, W, H, t, night, u);
  const fog = ctx.createLinearGradient(0, groundY - H * 0.1, 0, groundY + H * 0.06);
  fog.addColorStop(0, "rgba(255,255,255,0)");
  fog.addColorStop(0.55, night ? "rgba(180,200,235,.13)" : "rgba(255,255,255,.2)");
  fog.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = fog;
  ctx.fillRect(0, groundY - H * 0.1, W, H * 0.16);

  if (scene.place2) {
    ctx.save();
    ctx.beginPath(); ctx.rect(W / 2, 0, W / 2, H); ctx.clip();
    ctx.translate(W / 2, 0);
    drawBackground(ctx, W / 2, H, { ...scene, place: scene.place2, place2: null }, t, kind);
    ctx.restore();
    const seam = ctx.createLinearGradient(W / 2 - 14 * u, 0, W / 2 + 14 * u, 0);
    seam.addColorStop(0, "rgba(255,255,255,0)");
    seam.addColorStop(0.5, "rgba(255,255,255,.85)");
    seam.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = seam;
    ctx.fillRect(W / 2 - 14 * u, 0, 28 * u, H);
  }
}

interface CharOpts {
  name: string; desc: string; x: number; groundY: number; scale: number;
  emotion: string; gesture: string; speaking: boolean; t: number; kind: Kind; flip: boolean;
  look?: CharacterLook;
}

type Pt = [number, number];

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const mix = (c: number) => Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

const OUTLINE = "rgba(43,33,24,.5)";

/** Tô một hình với cel-shading: tông chính, bóng tối bên phải, sáng bên trái, viền sạch. */
function cel(ctx: CanvasRenderingContext2D, build: () => void, base: string, x: number, s: number, outline = true) {
  build();
  ctx.fillStyle = base;
  ctx.fill();
  ctx.save();
  build();
  ctx.clip();
  ctx.fillStyle = "rgba(30,20,40,.16)";
  ctx.fillRect(x + 6 * s, -2000, 2000, 4000);
  ctx.fillStyle = "rgba(255,255,255,.13)";
  ctx.fillRect(x - 2000, -2000, 2000 - 26 * s, 4000);
  ctx.restore();
  if (outline) {
    build();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.6 * s;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

function limb(ctx: CanvasRenderingContext2D, pts: Pt[], width: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.stroke();
}

interface Pose { le: Pt; lh: Pt; re: Pt; rh: Pt }

function poseFor(g: string, t: number, speaking: boolean, dir: number): Pose {
  const sway = Math.sin(t * 2.1) * 3;
  const base: Pose = { le: [-63, 64], lh: [-57, 130 + sway], re: [63, 64], rh: [57, 130 - sway] };
  const mirror = (p: Pose): Pose => dir > 0 ? p : {
    le: [-p.re[0], p.re[1]], lh: [-p.rh[0], p.rh[1]],
    re: [-p.le[0], p.le[1]], rh: [-p.lh[0], p.lh[1]],
  };
  let p = base;
  if (/kéo tay/.test(g)) {
    p = { ...base, re: [86, 22], rh: [148, 26 + Math.sin(t * 6) * 4] };
  } else if (/chỉ tay|chỉ về|đưa tay chỉ/.test(g)) {
    p = { ...base, re: [80, 6], rh: [132, -14 + Math.sin(t * 3) * 3] };
  } else if (/vẫy tay/.test(g)) {
    p = { ...base, re: [74, -34], rh: [56 + Math.sin(t * 9) * 17, -112] };
  } else if (/nhảy mừng/.test(g)) {
    const b = Math.abs(Math.sin(t * 6)) * 14;
    p = { le: [-76, -40], lh: [-92, -118 - b], re: [76, -40], rh: [92, -118 - b] };
  } else if (/khoanh tay/.test(g)) {
    p = { le: [-66, 78], lh: [40, 46], re: [66, 78], rh: [-40, 58] };
  } else if (/gọi điện/.test(g)) {
    p = { ...base, re: [72, 54], rh: [47, -66] };
  } else if (/ôm|đưa tay|làm phép|mở tay/.test(g)) {
    p = { le: [-80, 42], lh: [-108, 88], re: [80, 42], rh: [108, 88] };
  } else if (/chống nạnh|vênh/.test(g)) {
    p = { le: [-84, 56], lh: [-41, 106], re: [84, 56], rh: [41, 106] };
  } else if (/ăn|che miệng/.test(g)) {
    p = { ...base, re: [66, 68], rh: [13, -56 + Math.sin(t * 4) * 5] };
  } else if (/lau mồ hôi/.test(g)) {
    p = { ...base, re: [74, 18], rh: [36 + Math.sin(t * 6) * 12, -94] };
  } else if (/làm việc/.test(g)) {
    const a = Math.sin(t * 8) * 15;
    p = { le: [-58, 72], lh: [-34, 118 + a], re: [58, 72], rh: [34, 118 - a] };
  } else if (/ôm đầu|sốc/.test(g)) {
    p = { le: [-86, -26], lh: [-41, -120], re: [86, -26], rh: [41, -120] };
  } else if (/đi|chạy|kéo vali/.test(g)) {
    const sw = Math.sin(t * 7) * 34;
    p = { le: [-60, 66], lh: [-54 + sw, 128], re: [60, 66], rh: [54 - sw, 128] };
    if (/kéo vali/.test(g)) p = { ...p, le: [-64, 70], lh: [-86, 122] };
  } else if (/nghiêm túc|trầm|lạnh|nghiêm|chắp tay/.test(g)) {
    p = { le: [-61, 68], lh: [-9, 120], re: [61, 68], rh: [9, 120] };
  } else if (speaking) {
    const a = Math.sin(t * 5.2) * 9;
    p = { ...base, re: [68, 60], rh: [54, 8 + a] };
  }
  return mirror(p);
}

function drawCharacter(ctx: CanvasRenderingContext2D, o: CharOpts) {
  const look = o.look ?? defaultLook(o.name, o.desc, 0, o.kind);
  if (o.kind === "ke_chuyen") { drawStick(ctx, o, look); return; }
  if (o.kind === "ke_2d") { drawFlat(ctx, o, look); return; }
  const s = o.scale;
  const female = look.gender === "female";
  const elder = isElder(o.name, o.desc);
  const skin = SKINS[look.skin % SKINS.length] ?? SKINS[1]!;
  const hairHex = (HAIR_COLORS[look.hairColor % HAIR_COLORS.length] ?? HAIR_COLORS[0]!).hex;
  const outfitHex = (OUTFIT_COLORS[look.outfitColor % OUTFIT_COLORS.length] ?? OUTFIT_COLORS[0]!).hex;
  const g = `${o.gesture} ${o.emotion}`.toLowerCase();
  const walking = /đi|chạy|kéo vali/.test(g);
  const jump = /nhảy mừng/.test(g) ? Math.abs(Math.sin(o.t * 6)) * 26 : 0;
  const bob = (walking ? Math.abs(Math.sin(o.t * 7)) * 7 : Math.sin(o.t * 2 + hash(o.name) % 5) * 2.2) + jump;
  const x = o.x;
  const feetY = o.groundY - bob * s;
  const hipY = feetY - 188 * s;
  const waistY = feetY - 250 * s;
  const shoulderY = feetY - 320 * s;
  const chinY = feetY - 392 * s;
  const headCY = chinY - 52 * s;
  const dir = o.flip ? -1 : 1;
  const shHalf = (female ? 47 : 55) * s;
  const waistHalf = (female ? 33 : 40) * s;
  const hipHalf = (female ? 45 : 42) * s;
  const skirt = look.outfit === "dress" || (female && (look.outfit === "student" || look.outfit === "reporter"));
  const pantsHex = look.outfit === "suit" || look.outfit === "reporter" ? "#333a47"
    : look.outfit === "student" ? "#2c3a5e"
    : look.outfit === "rural" ? "#3a3230"
    : look.outfit === "worker" ? "#4a5058" : "#3a4a6b";
  const swing = walking ? Math.sin(o.t * 7) * 40 * s : 0;

  ctx.save();
  // bóng đổ dưới chân
  ctx.fillStyle = "rgba(0,0,0,.2)";
  ctx.beginPath(); ctx.ellipse(x, o.groundY + 7 * s, 72 * s, 13 * s, 0, 0, Math.PI * 2); ctx.fill();

  // tóc sau lưng (dài / đuôi ngựa / hai bên / bob)
  drawBackHair(ctx, look, x, headCY, shoulderY, hipY, s, hairHex, o.t);

  // chân
  const legTopY = skirt ? hipY + 52 * s : hipY + 6 * s;
  for (const side of [-1, 1]) {
    const footX = x + side * 25 * s + (side < 0 ? -swing : swing);
    const kneeX = x + side * 23 * s + (side < 0 ? -swing * 0.45 : swing * 0.45);
    const kneeY = feetY - 96 * s;
    if (skirt) {
      limb(ctx, [[x + side * 22 * s, legTopY], [kneeX, kneeY], [footX, feetY - 10 * s]], 25 * s, skin);
      limb(ctx, [[kneeX, kneeY], [footX, feetY - 10 * s]], 25 * s, shade(skin, -0.06));
    } else {
      limb(ctx, [[x + side * 21 * s, hipY], [kneeX, kneeY], [footX, feetY - 12 * s]], 31 * s, pantsHex);
      limb(ctx, [[kneeX, kneeY], [footX, feetY - 12 * s]], 29 * s, shade(pantsHex, side > 0 ? -0.14 : 0.05));
      // gấu quần
      limb(ctx, [[footX - 13 * s, feetY - 20 * s], [footX + 13 * s, feetY - 20 * s]], 7 * s, shade(pantsHex, -0.22));
    }
    // giày
    const shoeHex = look.outfit === "rural" ? "#8a5a36" : look.outfit === "casual" || look.outfit === "hoodie" ? "#f2f2f2" : "#2b2118";
    cel(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(footX - 15 * s, feetY - 12 * s);
      ctx.quadraticCurveTo(footX + side * 26 * s, feetY - 13 * s, footX + side * 30 * s, feetY - 2 * s);
      ctx.lineTo(footX + side * 30 * s, feetY + 3 * s);
      ctx.lineTo(footX - 15 * s, feetY + 3 * s);
      ctx.closePath();
    }, shoeHex, footX, s);
    if (skirt && look.outfit !== "student") {
      ctx.fillStyle = shoeHex;
      ctx.fillRect(footX - 14 * s, feetY + 2 * s, 9 * s, 11 * s); // gót
    }
    if (look.outfit === "casual" || look.outfit === "hoodie") {
      ctx.strokeStyle = outfitHex; ctx.lineWidth = 5 * s;
      ctx.beginPath(); ctx.moveTo(footX - 13 * s, feetY - 4 * s); ctx.lineTo(footX + side * 27 * s, feetY - 4 * s); ctx.stroke();
    }
  }

  // thân / trang phục
  const hemY = look.outfit === "dress" ? hipY + 74 * s : skirt ? hipY + 58 * s : hipY + 30 * s;
  const hemHalf = look.outfit === "dress" ? 82 * s : skirt ? 62 * s : hipHalf + 4 * s;
  const torso = () => {
    ctx.beginPath();
    ctx.moveTo(x - shHalf, shoulderY + 8 * s);
    ctx.quadraticCurveTo(x - shHalf - 4 * s, waistY, x - waistHalf, waistY + 6 * s);
    ctx.quadraticCurveTo(x - hemHalf, hemY - 26 * s, x - hemHalf, hemY);
    if (look.outfit === "student" && skirt) {
      // gấu váy xếp ly
      for (let i = 0; i <= 6; i++) {
        const px = x - hemHalf + (i / 6) * hemHalf * 2;
        ctx.lineTo(px, hemY + (i % 2 ? 7 : 0) * s);
      }
    } else {
      ctx.quadraticCurveTo(x, hemY + 9 * s, x + hemHalf, hemY);
    }
    ctx.quadraticCurveTo(x + hemHalf, hemY - 26 * s, x + waistHalf, waistY + 6 * s);
    ctx.quadraticCurveTo(x + shHalf + 4 * s, waistY, x + shHalf, shoulderY + 8 * s);
    ctx.quadraticCurveTo(x, shoulderY - 13 * s, x - shHalf, shoulderY + 8 * s);
    ctx.closePath();
  };
  const torsoBase = look.outfit === "student" ? "#f7f4ec"
    : look.outfit === "rural" ? shade(outfitHex, 0.18)
    : outfitHex;
  cel(ctx, torso, torsoBase, x, s);
  if (skirt && look.outfit === "student") {
    // phần váy navy dưới eo
    ctx.save(); torso(); ctx.clip();
    ctx.fillStyle = "#2c3a5e";
    ctx.fillRect(x - hemHalf - 4, waistY + 16 * s, hemHalf * 2 + 8, hemY - waistY);
    ctx.fillStyle = "rgba(0,0,0,.18)";
    ctx.fillRect(x + 6 * s, waistY + 16 * s, hemHalf, hemY - waistY);
    ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 2.4 * s;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(x + i * 15 * s, waistY + 20 * s); ctx.lineTo(x + i * 19 * s, hemY + 4 * s); ctx.stroke();
    }
    ctx.restore();
  }
  drawOutfitDetails(ctx, look, x, shoulderY, waistY, hipY, hemY, shHalf, waistHalf, s, outfitHex, skin);

  // tay (tay xa trước, tay gần sau khi khoanh tay)
  const pose = poseFor(g, o.t, o.speaking, dir);
  const crossed = /khoanh tay/.test(g);
  const drawArm = (side: -1 | 1, elbow: Pt, hand: Pt) => {
    const sh: Pt = [x + side * (shHalf - 4 * s), shoulderY + 16 * s];
    const el: Pt = [x + elbow[0] * s, shoulderY + elbow[1] * s];
    const ha: Pt = [x + hand[0] * s, shoulderY + hand[1] * s];
    const shortSleeve = look.outfit === "casual" || look.outfit === "rural" || look.outfit === "dress";
    const sleeveEnd: Pt = shortSleeve
      ? [sh[0] + (el[0] - sh[0]) * 0.55, sh[1] + (el[1] - sh[1]) * 0.55]
      : el;
    limb(ctx, [sh, el], 27 * s, shortSleeve ? skin : torsoBase);
    if (shortSleeve) limb(ctx, [sh, sleeveEnd], 30 * s, torsoBase);
    else limb(ctx, [sh, el], 27 * s, shade(torsoBase, side > 0 ? -0.1 : 0.04));
    limb(ctx, [el, ha], 19 * s, skin);
    // bàn tay
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.ellipse(ha[0], ha[1], 11 * s, 13 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2 * s; ctx.stroke();
    if (/chỉ tay|chỉ về/.test(g) && side === dir) {
      limb(ctx, [ha, [ha[0] + dir * 22 * s, ha[1] - 3 * s]], 7 * s, skin);
    }
    if (look.accessory === 3 && !female && side < 0) {
      ctx.strokeStyle = "#8a7a63"; ctx.lineWidth = 6 * s;
      ctx.beginPath(); ctx.arc(ha[0], ha[1] - 12 * s, 11 * s, 0, Math.PI * 2); ctx.stroke();
    }
    return ha;
  };
  const leftHand = drawArm(-1, pose.le, pose.lh);
  const rightHand = drawArm(1, pose.re, pose.rh);
  if (crossed) drawArm(1, pose.re, pose.rh); // tay trên đè rõ đường khoanh
  void leftHand;

  // micro phóng viên khi đang nói / chỉ tay
  if (look.outfit === "reporter" && (o.speaking || /chỉ tay/.test(g))) {
    const ha = dir > 0 ? rightHand : leftHand;
    ctx.save();
    ctx.translate(ha[0], ha[1]);
    ctx.rotate(dir * -0.5);
    ctx.fillStyle = "#2b2118";
    rr(ctx, -6 * s, -58 * s, 12 * s, 62 * s, 5 * s); ctx.fill();
    ctx.fillStyle = outfitHex;
    rr(ctx, -17 * s, -46 * s, 34 * s, 30 * s, 6 * s); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center";
    ctx.font = `800 ${Math.round(15 * s)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillText("TV", 0, -25 * s);
    ctx.fillStyle = "#3c4048";
    ctx.beginPath(); ctx.arc(0, -66 * s, 17 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.35)";
    ctx.beginPath(); ctx.arc(-6 * s, -72 * s, 6 * s, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (/gọi điện/.test(g)) {
    const ha = dir > 0 ? rightHand : leftHand;
    ctx.fillStyle = "#1c1c22";
    rr(ctx, ha[0] - 11 * s, ha[1] - 30 * s, 22 * s, 48 * s, 6 * s); ctx.fill();
    ctx.fillStyle = "#7fd4ff";
    rr(ctx, ha[0] - 7 * s, ha[1] - 24 * s, 14 * s, 34 * s, 3 * s); ctx.fill();
  }
  if (/kéo vali/.test(g)) {
    const ha = leftHand;
    ctx.strokeStyle = "#555"; ctx.lineWidth = 6 * s;
    ctx.beginPath(); ctx.moveTo(ha[0], ha[1]); ctx.lineTo(x - dir * 128 * s, feetY - 74 * s); ctx.stroke();
    cel(ctx, () => rr(ctx, x - dir * 128 * s - 36 * s, feetY - 78 * s, 72 * s, 80 * s, 12 * s), "#e56399", x - dir * 128 * s, s);
    ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 4 * s;
    ctx.beginPath(); ctx.moveTo(x - dir * 128 * s - 36 * s, feetY - 40 * s); ctx.lineTo(x - dir * 128 * s + 36 * s, feetY - 40 * s); ctx.stroke();
  }

  // cổ
  ctx.fillStyle = shade(skin, -0.08);
  ctx.fillRect(x - 13 * s, chinY - 16 * s, 26 * s, 34 * s);
  ctx.fillStyle = "rgba(120,70,40,.25)";
  ctx.beginPath(); ctx.ellipse(x, chinY + 2 * s, 15 * s, 8 * s, 0, 0, Math.PI); ctx.fill();

  drawHead(ctx, o, look, x, headCY, s, skin, hairHex, elder, g);
  ctx.restore();
}

function drawBackHair(
  ctx: CanvasRenderingContext2D, look: CharacterLook, x: number, headCY: number,
  shoulderY: number, hipY: number, s: number, hairHex: string, t: number,
) {
  const sway = Math.sin(t * 1.8) * 4 * s;
  if (look.hair === "long") {
    cel(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(x - 52 * s, headCY - 30 * s);
      ctx.quadraticCurveTo(x - 66 * s, shoulderY + 40 * s, x - 54 * s + sway, hipY + 6 * s);
      ctx.quadraticCurveTo(x - 30 * s, hipY - 22 * s, x - 18 * s, hipY + 2 * s);
      ctx.quadraticCurveTo(x, hipY - 26 * s, x + 18 * s, hipY + 2 * s);
      ctx.quadraticCurveTo(x + 30 * s, hipY - 22 * s, x + 54 * s + sway, hipY + 6 * s);
      ctx.quadraticCurveTo(x + 66 * s, shoulderY + 40 * s, x + 52 * s, headCY - 30 * s);
      ctx.quadraticCurveTo(x, headCY - 78 * s, x - 52 * s, headCY - 30 * s);
      ctx.closePath();
    }, hairHex, x, s);
  } else if (look.hair === "ponytail") {
    cel(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(x + 30 * s, headCY - 52 * s);
      ctx.quadraticCurveTo(x + 86 * s, headCY - 6 * s, x + 72 * s + sway, shoulderY + 92 * s);
      ctx.quadraticCurveTo(x + 52 * s, shoulderY + 60 * s, x + 44 * s, headCY - 6 * s);
      ctx.quadraticCurveTo(x + 38 * s, headCY - 34 * s, x + 30 * s, headCY - 52 * s);
      ctx.closePath();
    }, hairHex, x + 50 * s, s);
    ctx.fillStyle = "#e85d43";
    ctx.beginPath(); ctx.arc(x + 34 * s, headCY - 50 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
  } else if (look.hair === "twin") {
    for (const side of [-1, 1]) {
      cel(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(x + side * 40 * s, headCY - 44 * s);
        ctx.quadraticCurveTo(x + side * 84 * s, headCY + 30 * s, x + side * 66 * s + sway * side, shoulderY + 76 * s);
        ctx.quadraticCurveTo(x + side * 44 * s, shoulderY + 30 * s, x + side * 42 * s, headCY - 10 * s);
        ctx.closePath();
      }, hairHex, x + side * 55 * s, s);
      ctx.fillStyle = "#e56399";
      ctx.beginPath(); ctx.arc(x + side * 44 * s, headCY - 42 * s, 9 * s, 0, Math.PI * 2); ctx.fill();
    }
  } else if (look.hair === "bob") {
    cel(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(x - 54 * s, headCY - 24 * s);
      ctx.quadraticCurveTo(x - 60 * s, shoulderY + 18 * s, x - 46 * s, shoulderY + 30 * s);
      ctx.quadraticCurveTo(x, shoulderY + 8 * s, x + 46 * s, shoulderY + 30 * s);
      ctx.quadraticCurveTo(x + 60 * s, shoulderY + 18 * s, x + 54 * s, headCY - 24 * s);
      ctx.quadraticCurveTo(x, headCY - 80 * s, x - 54 * s, headCY - 24 * s);
      ctx.closePath();
    }, hairHex, x, s);
  }
}

function drawOutfitDetails(
  ctx: CanvasRenderingContext2D, look: CharacterLook, x: number, shoulderY: number,
  waistY: number, hipY: number, hemY: number, shHalf: number, waistHalf: number,
  s: number, outfitHex: string, skin: string,
) {
  const dark = shade(outfitHex, -0.28);
  ctx.save();
  ctx.lineJoin = "round";
  if (look.outfit === "reporter" || look.outfit === "suit") {
    // áo trong + ve áo
    ctx.fillStyle = "#f7f4ec";
    ctx.beginPath();
    ctx.moveTo(x - 22 * s, shoulderY - 4 * s);
    ctx.lineTo(x + 22 * s, shoulderY - 4 * s);
    ctx.lineTo(x + 12 * s, waistY + 8 * s);
    ctx.lineTo(x - 12 * s, waistY + 8 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = dark;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + side * 20 * s, shoulderY - 6 * s);
      ctx.lineTo(x + side * 44 * s, shoulderY + 30 * s);
      ctx.lineTo(x + side * 16 * s, waistY - 6 * s);
      ctx.lineTo(x + side * 8 * s, shoulderY + 44 * s);
      ctx.closePath(); ctx.fill();
    }
    if (look.outfit === "suit") {
      // cà vạt
      ctx.fillStyle = "#8c2f3e";
      ctx.beginPath();
      ctx.moveTo(x - 8 * s, shoulderY + 2 * s); ctx.lineTo(x + 8 * s, shoulderY + 2 * s);
      ctx.lineTo(x + 6 * s, waistY - 24 * s); ctx.lineTo(x, waistY - 8 * s); ctx.lineTo(x - 6 * s, waistY - 24 * s);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillRect(x + 30 * s, shoulderY + 52 * s, 16 * s, 10 * s); // khăn túi
    } else {
      // thẻ báo chí
      ctx.strokeStyle = "#8a7a63"; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(x - 14 * s, shoulderY + 6 * s); ctx.lineTo(x - 30 * s, shoulderY + 62 * s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 14 * s, shoulderY + 6 * s); ctx.lineTo(x + 30 * s, shoulderY + 62 * s); ctx.stroke();
      ctx.fillStyle = "#fff";
      rr(ctx, x + 18 * s, shoulderY + 60 * s, 30 * s, 42 * s, 5 * s); ctx.fill();
      ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2 * s; ctx.stroke();
      ctx.fillStyle = "#e85d43"; ctx.fillRect(x + 18 * s, shoulderY + 60 * s, 30 * s, 13 * s);
      ctx.fillStyle = "#fff"; ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(10 * s)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText("PRESS", x + 33 * s, shoulderY + 70 * s);
      ctx.fillStyle = shade(skin, 0);
      ctx.beginPath(); ctx.arc(x + 33 * s, shoulderY + 86 * s, 8 * s, 0, Math.PI * 2); ctx.fill();
    }
    // cúc áo + thắt lưng
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(x + 14 * s, waistY + 16 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
  } else if (look.outfit === "student") {
    ctx.fillStyle = "#2c3a5e";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + side * 6 * s, shoulderY - 6 * s);
      ctx.lineTo(x + side * 34 * s, shoulderY + 8 * s);
      ctx.lineTo(x + side * 22 * s, shoulderY + 34 * s);
      ctx.lineTo(x + side * 4 * s, shoulderY + 22 * s);
      ctx.closePath(); ctx.fill();
    }
    // nơ / cà vạt học sinh
    ctx.fillStyle = "#e85d43";
    ctx.beginPath();
    ctx.moveTo(x, shoulderY + 16 * s);
    ctx.lineTo(x - 18 * s, shoulderY + 6 * s); ctx.lineTo(x - 16 * s, shoulderY + 30 * s);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, shoulderY + 16 * s);
    ctx.lineTo(x + 18 * s, shoulderY + 6 * s); ctx.lineTo(x + 16 * s, shoulderY + 30 * s);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x, shoulderY + 17 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(43,33,24,.25)"; ctx.lineWidth = 2.4 * s;
    ctx.beginPath(); ctx.moveTo(x, shoulderY + 34 * s); ctx.lineTo(x, waistY + 14 * s); ctx.stroke();
  } else if (look.outfit === "rural") {
    ctx.strokeStyle = dark; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(x, shoulderY + 4 * s); ctx.lineTo(x, hemY - 8 * s); ctx.stroke();
    ctx.fillStyle = "#f7f4ec";
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.arc(x + 9 * s, shoulderY + (34 + i * 38) * s, 4.5 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(x - waistHalf - 8 * s, hemY - 14 * s); ctx.lineTo(x + waistHalf + 8 * s, hemY - 14 * s); ctx.stroke();
  } else if (look.outfit === "worker") {
    ctx.fillStyle = "#f2b544";
    ctx.fillRect(x - shHalf, shoulderY + 62 * s, shHalf * 2, 13 * s);
    ctx.fillRect(x - waistHalf - 6 * s, waistY + 30 * s, (waistHalf + 6 * s) * 2, 13 * s);
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.fillRect(x - shHalf, shoulderY + 66 * s, shHalf * 2, 4 * s);
    ctx.strokeStyle = dark; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(x, shoulderY); ctx.lineTo(x, hemY - 6 * s); ctx.stroke();
  } else if (look.outfit === "hoodie") {
    ctx.strokeStyle = dark; ctx.lineWidth = 5 * s; ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + side * 12 * s, shoulderY + 16 * s);
      ctx.quadraticCurveTo(x + side * 16 * s, shoulderY + 44 * s, x + side * 13 * s, shoulderY + 62 * s);
      ctx.stroke();
    }
    ctx.fillStyle = shade(outfitHex, -0.12);
    rr(ctx, x - 34 * s, waistY + 26 * s, 68 * s, 44 * s, 10 * s); ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2 * s; ctx.stroke();
  } else if (look.outfit === "dress") {
    ctx.fillStyle = dark;
    ctx.fillRect(x - waistHalf - 3 * s, waistY + 2 * s, (waistHalf + 3 * s) * 2, 15 * s);
    ctx.fillStyle = "#f2b544";
    rr(ctx, x - 11 * s, waistY + 4 * s, 22 * s, 11 * s, 3 * s); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.lineWidth = 3 * s;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * 16 * s, waistY + 20 * s);
      ctx.quadraticCurveTo(x + i * 24 * s, (waistY + hemY) / 2, x + i * 30 * s, hemY - 6 * s);
      ctx.stroke();
    }
    // cổ váy
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.ellipse(x, shoulderY + 2 * s, 20 * s, 13 * s, 0, 0, Math.PI); ctx.fill();
  } else {
    // casual: cổ tròn + sọc ngực
    ctx.strokeStyle = dark; ctx.lineWidth = 6 * s;
    ctx.beginPath(); ctx.arc(x, shoulderY - 2 * s, 19 * s, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.fillRect(x - waistHalf - 8 * s, shoulderY + 56 * s, (waistHalf + 8 * s) * 2, 12 * s);
    ctx.fillStyle = dark;
    ctx.fillRect(x - waistHalf - 8 * s, shoulderY + 72 * s, (waistHalf + 8 * s) * 2, 6 * s);
  }
  // nếp gấp vải nhẹ hai bên eo
  ctx.strokeStyle = "rgba(0,0,0,.14)"; ctx.lineWidth = 3 * s; ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + side * (waistHalf - 4 * s), waistY - 26 * s);
    ctx.quadraticCurveTo(x + side * (waistHalf + 2 * s), waistY + 16 * s, x + side * (waistHalf - 6 * s), hipY + 18 * s);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHead(
  ctx: CanvasRenderingContext2D, o: CharOpts, look: CharacterLook,
  x: number, headCY: number, s: number, skin: string, hairHex: string,
  elder: boolean, g: string,
) {
  const female = look.gender === "female";
  const hw = (female ? 44 : 47) * s;
  const sad = /buồn|khóc|lo|mệt|thở dài|lo lắng/.test(g);
  const worried = /lo|lo lắng/.test(g);
  const serious = /nghiêm túc|trầm|lạnh|nghiêm/.test(g);
  const surprised = /ngạc nhiên|sốc|che miệng/.test(g);
  const happy = /cười|ấm áp|hiền|nhảy mừng|vẫy|vui/.test(g);
  const tilt = (sad ? 0.05 : surprised ? -0.04 : happy ? -0.03 : 0) + (o.speaking ? Math.sin(o.t * 5.2) * 0.012 : 0);
  const nodY = (sad ? 5 : 0) * s;

  ctx.save();
  ctx.translate(x, headCY + nodY);
  ctx.rotate(tilt);
  // tai
  ctx.fillStyle = skin;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * hw, 8 * s, 9 * s, 14 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2 * s; ctx.stroke();
    if (female && look.accessory === 3) {
      ctx.fillStyle = "#f2b544";
      ctx.beginPath(); ctx.arc(side * hw, 24 * s, 4.5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = skin;
    }
  }
  // mặt: trán tròn, má mềm, cằm thon
  const face = () => {
    ctx.beginPath();
    ctx.moveTo(-hw, -14 * s);
    ctx.bezierCurveTo(-hw, -52 * s, -hw * 0.55, -60 * s, 0, -60 * s);
    ctx.bezierCurveTo(hw * 0.55, -60 * s, hw, -52 * s, hw, -14 * s);
    ctx.bezierCurveTo(hw, 22 * s, hw * 0.62, 48 * s, 0, 58 * s);
    ctx.bezierCurveTo(-hw * 0.62, 48 * s, -hw, 22 * s, -hw, -14 * s);
    ctx.closePath();
  };
  cel(ctx, face, skin, 0, s);
  if (elder) {
    ctx.strokeStyle = "rgba(120,80,50,.35)"; ctx.lineWidth = 2 * s; ctx.lineCap = "round";
    for (const dy of [-34, -27]) {
      ctx.beginPath(); ctx.moveTo(-20 * s, dy * s); ctx.quadraticCurveTo(0, (dy - 4) * s, 20 * s, dy * s); ctx.stroke();
    }
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 16 * s, 26 * s);
      ctx.quadraticCurveTo(side * 24 * s, 36 * s, side * 20 * s, 44 * s);
      ctx.stroke();
    }
  }

  // mắt anime: tròng màu, con ngươi, hai điểm sáng, mi trên dày
  const eyeHex = (EYE_COLORS[look.eyeColor % EYE_COLORS.length] ?? EYE_COLORS[0]!).hex;
  const blink = (o.t * 0.55 + (hash(o.name) % 7) * 0.37) % 3.6 > 3.45;
  const eyeOpen = blink ? 0.08 : surprised ? 1.18 : sad ? 0.78 : 1;
  for (const side of [-1, 1]) {
    const ex = side * 19 * s;
    const ey = 4 * s;
    const ew = (female ? 9.5 : 8.5) * s;
    const eh = (female ? 13 : 11) * s * eyeOpen;
    if (happy && /cười/.test(g) && !o.speaking) {
      ctx.strokeStyle = "#2b2118"; ctx.lineWidth = 4 * s; ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(ex, ey + 4 * s, ew, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    } else if (blink) {
      ctx.strokeStyle = "#2b2118"; ctx.lineWidth = 3.6 * s; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(ex - ew, ey); ctx.quadraticCurveTo(ex, ey + 4 * s, ex + ew, ey); ctx.stroke();
    } else {
      // lòng trắng
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.ellipse(ex, ey, ew, eh, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.beginPath(); ctx.ellipse(ex, ey, ew, eh, 0, 0, Math.PI * 2); ctx.clip();
      const grad = ctx.createLinearGradient(0, ey - eh, 0, ey + eh);
      grad.addColorStop(0, shade(eyeHex, -0.35));
      grad.addColorStop(0.55, eyeHex);
      grad.addColorStop(1, shade(eyeHex, 0.45));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.ellipse(ex, ey + 1 * s, ew * 0.72, eh * 0.92, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#1c1410";
      ctx.beginPath(); ctx.ellipse(ex, ey + 1 * s, ew * 0.34, eh * 0.48, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(ex - ew * 0.28, ey - eh * 0.34, 3.2 * s, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(ex + ew * 0.3, ey + eh * 0.36, 1.9 * s, 0, Math.PI * 2); ctx.fill();
      // bóng mí trên
      ctx.fillStyle = "rgba(60,35,25,.28)";
      ctx.fillRect(ex - ew, ey - eh, ew * 2, eh * 0.42);
      ctx.restore();
      // viền mi trên + đuôi mi
      ctx.strokeStyle = "#2b2118"; ctx.lineCap = "round";
      ctx.lineWidth = (female ? 4.6 : 3.8) * s;
      ctx.beginPath();
      ctx.moveTo(ex - ew - 1 * s, ey - eh * 0.28);
      ctx.quadraticCurveTo(ex, ey - eh - 4 * s, ex + ew + (female ? 4 : 1) * s, ey - eh * 0.42);
      ctx.stroke();
      ctx.lineWidth = 2 * s;
      ctx.strokeStyle = "rgba(43,33,24,.55)";
      ctx.beginPath();
      ctx.moveTo(ex - ew * 0.7, ey + eh * 0.82);
      ctx.quadraticCurveTo(ex, ey + eh + 2.5 * s, ex + ew * 0.7, ey + eh * 0.82);
      ctx.stroke();
      // nếp mí
      ctx.strokeStyle = "rgba(150,100,70,.5)";
      ctx.beginPath();
      ctx.moveTo(ex - ew * 0.85, ey - eh - 7 * s);
      ctx.quadraticCurveTo(ex, ey - eh - 11 * s, ex + ew * 0.85, ey - eh - 7 * s);
      ctx.stroke();
    }
    // lông mày
    const by = -19 * s + (surprised ? -5 * s : serious ? 2 * s : 0);
    ctx.strokeStyle = shade(hairHex, -0.1);
    ctx.lineWidth = (female ? 3.4 : 4.6) * s;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (worried || sad) {
      ctx.moveTo(ex - side * 11 * s, by + 5 * s);
      ctx.quadraticCurveTo(ex, by - 3 * s, ex + side * 11 * s, by - 5 * s);
    } else if (serious) {
      ctx.moveTo(ex - side * 11 * s, by - 4 * s);
      ctx.lineTo(ex + side * 11 * s, by + 3 * s);
    } else {
      ctx.moveTo(ex - 11 * s, by + 2 * s);
      ctx.quadraticCurveTo(ex, by - 5 * s, ex + 11 * s, by + 1 * s);
    }
    ctx.stroke();
  }

  // mũi nhỏ + má hồng
  ctx.strokeStyle = "rgba(160,105,70,.75)"; ctx.lineWidth = 2.4 * s; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(2 * s, 14 * s);
  ctx.quadraticCurveTo(5 * s, 21 * s, 1 * s, 24 * s);
  ctx.stroke();
  ctx.fillStyle = female ? "rgba(255,130,140,.38)" : "rgba(255,140,130,.2)";
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * 30 * s, 24 * s, 10 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
  }

  // miệng
  const my = 38 * s;
  ctx.lineCap = "round";
  if (o.speaking) {
    const open = (0.32 + Math.abs(Math.sin(o.t * 10.5 + hash(o.name) % 4)) * 0.68) * 9 * s;
    ctx.fillStyle = "#7c3327";
    ctx.beginPath(); ctx.ellipse(0, my, 8.5 * s, open, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.ellipse(0, my - open * 0.62, 7 * s, open * 0.34, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = "#e88a8a";
    ctx.beginPath(); ctx.ellipse(0, my + open * 0.55, 5.5 * s, open * 0.36, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(140,70,60,.8)"; ctx.lineWidth = 2.2 * s;
    ctx.beginPath(); ctx.ellipse(0, my, 8.5 * s, open, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (/khóc/.test(g)) {
    ctx.strokeStyle = "#8c4a3a"; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.arc(0, my + 12 * s, 10 * s, Math.PI * 1.18, Math.PI * 1.82); ctx.stroke();
    ctx.fillStyle = "#7fd4ff";
    for (const side of [-1, 1]) {
      const dy = ((o.t * 64 + (side > 0 ? 26 : 0)) % 52) * s;
      ctx.beginPath(); ctx.ellipse(side * 19 * s, 18 * s + dy, 3.6 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (surprised) {
    ctx.fillStyle = "#7c3327";
    ctx.beginPath(); ctx.ellipse(0, my + 2 * s, 6.5 * s, 9 * s, 0, 0, Math.PI * 2); ctx.fill();
  } else if (serious) {
    ctx.strokeStyle = "#8c4a3a"; ctx.lineWidth = 3.2 * s;
    ctx.beginPath(); ctx.moveTo(-8 * s, my); ctx.lineTo(8 * s, my); ctx.stroke();
  } else if (sad || worried) {
    ctx.strokeStyle = "#8c4a3a"; ctx.lineWidth = 3.2 * s;
    ctx.beginPath(); ctx.arc(0, my + 10 * s, 9 * s, Math.PI * 1.22, Math.PI * 1.78); ctx.stroke();
  } else {
    ctx.strokeStyle = "#a04a3a"; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.arc(0, my - 5 * s, 11 * s, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    ctx.strokeStyle = "rgba(255,150,150,.65)"; ctx.lineWidth = 2.4 * s;
    ctx.beginPath(); ctx.arc(0, my - 3 * s, 8 * s, Math.PI * 0.3, Math.PI * 0.7); ctx.stroke();
  }

  drawFrontHair(ctx, look, hw, s, hairHex, female);

  // kính
  if (look.accessory === 1) {
    ctx.strokeStyle = "#2b2118"; ctx.lineWidth = 3.4 * s;
    for (const side of [-1, 1]) {
      rr(ctx, side * 19 * s - 15 * s, -11 * s, 30 * s, 27 * s, 8 * s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(side * 34 * s, -4 * s); ctx.lineTo(side * hw, -8 * s); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-4 * s, -4 * s); ctx.quadraticCurveTo(0, -8 * s, 4 * s, -4 * s); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(-26 * s, 10 * s); ctx.lineTo(-16 * s, -8 * s); ctx.stroke();
  }
  // kẹp tóc hoa
  if (female && look.accessory === 2) {
    const cx = hw * 0.72, cy = -38 * s;
    ctx.fillStyle = "#e56399";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 7 * s, cy + Math.sin(a) * 7 * s, 6 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = "#ffd94d";
    ctx.beginPath(); ctx.arc(cx, cy, 5 * s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  if (/lau mồ hôi|mệt/.test(g)) {
    ctx.fillStyle = "#7fd4ff";
    for (let i = 0; i < 3; i++) {
      const dy = ((o.t * 56 + i * 24) % 64) * s;
      ctx.beginPath(); ctx.ellipse(x + hw + 8 * s, headCY - 18 * s + dy, 4.5 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawFrontHair(
  ctx: CanvasRenderingContext2D, look: CharacterLook, hw: number, s: number,
  hairHex: string, female: boolean,
) {
  const light = shade(hairHex, 0.38);
  const highlight = (pts: Pt[], w = 5) => {
    ctx.strokeStyle = light; ctx.globalAlpha = 0.55; ctx.lineWidth = w * s; ctx.lineCap = "round";
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px * s, py * s) : ctx.lineTo(px * s, py * s)));
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  if (!female) {
    if (look.hair === "buzz") {
      cel(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(-hw, -16 * s);
        ctx.bezierCurveTo(-hw, -54 * s, -hw * 0.5, -64 * s, 0, -64 * s);
        ctx.bezierCurveTo(hw * 0.5, -64 * s, hw, -54 * s, hw, -16 * s);
        ctx.quadraticCurveTo(0, -34 * s, -hw, -16 * s);
        ctx.closePath();
      }, hairHex, 0, s);
      return;
    }
    cel(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-hw - 2 * s, 2 * s);
      ctx.bezierCurveTo(-hw - 4 * s, -48 * s, -hw * 0.5, -68 * s, 2 * s, -67 * s);
      ctx.bezierCurveTo(hw * 0.62, -66 * s, hw + 3 * s, -44 * s, hw + 1 * s, 0);
      if (look.hair === "spiky") {
        ctx.lineTo(hw * 0.78, -26 * s); ctx.lineTo(hw * 0.55, -8 * s);
        ctx.lineTo(hw * 0.34, -30 * s); ctx.lineTo(hw * 0.1, -12 * s);
        ctx.lineTo(-hw * 0.14, -32 * s); ctx.lineTo(-hw * 0.38, -14 * s);
        ctx.lineTo(-hw * 0.62, -30 * s); ctx.lineTo(-hw * 0.82, -10 * s);
      } else if (look.hair === "sidepart") {
        ctx.quadraticCurveTo(hw * 0.4, -30 * s, -hw * 0.2, -26 * s);
        ctx.quadraticCurveTo(-hw * 0.72, -24 * s, -hw - 2 * s, 2 * s);
      } else if (look.hair === "wavy") {
        for (let i = 0; i < 5; i++) {
          const px = hw - (i / 5) * hw * 2;
          ctx.quadraticCurveTo(px - hw * 0.2, (i % 2 ? -34 : -18) * s, px - hw * 0.4, -24 * s);
        }
      } else {
        ctx.quadraticCurveTo(hw * 0.5, -22 * s, 0, -27 * s);
        ctx.quadraticCurveTo(-hw * 0.5, -22 * s, -hw - 2 * s, 2 * s);
      }
      ctx.closePath();
    }, hairHex, 0, s);
    highlight([[-30, -52], [-8, -60], [18, -56]]);
    highlight([[24, -44], [38, -34]], 4);
    return;
  }
  // nữ: mái + tóc hai bên mặt
  cel(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-hw - 5 * s, 34 * s);
    ctx.bezierCurveTo(-hw - 9 * s, -30 * s, -hw * 0.6, -68 * s, 0, -68 * s);
    ctx.bezierCurveTo(hw * 0.6, -68 * s, hw + 9 * s, -30 * s, hw + 5 * s, 34 * s);
    ctx.quadraticCurveTo(hw * 0.86, 6 * s, hw * 0.8, -16 * s);
    if (look.hair === "bun" || look.hair === "ponytail") {
      // mái vuốt gọn lên
      ctx.quadraticCurveTo(hw * 0.4, -44 * s, 0, -42 * s);
      ctx.quadraticCurveTo(-hw * 0.4, -44 * s, -hw * 0.8, -16 * s);
    } else {
      // mái thưa từng lọn
      ctx.lineTo(hw * 0.62, -30 * s); ctx.lineTo(hw * 0.44, -14 * s);
      ctx.lineTo(hw * 0.24, -32 * s); ctx.lineTo(hw * 0.05, -16 * s);
      ctx.lineTo(-hw * 0.14, -32 * s); ctx.lineTo(-hw * 0.34, -15 * s);
      ctx.lineTo(-hw * 0.54, -30 * s); ctx.lineTo(-hw * 0.8, -16 * s);
    }
    ctx.quadraticCurveTo(-hw * 0.86, 6 * s, -hw - 5 * s, 34 * s);
    ctx.closePath();
  }, hairHex, 0, s);
  if (look.hair === "bun") {
    cel(ctx, () => {
      ctx.beginPath(); ctx.arc(0, -70 * s, 24 * s, 0, Math.PI * 2);
    }, hairHex, 0, s);
    highlight([[-12, -80], [2, -86], [14, -78]], 4);
  }
  highlight([[-34, -48], [-12, -60], [14, -58]]);
  highlight([[26, -50], [40, -36]], 4);
  highlight([[-42, -6], [-44, 18]], 4);
}

/** Người que kể chuyện: giữ nét que nhưng tỉ lệ gọn, có tóc và mặt rõ. */
// ---------- Nhân vật 2D phẳng (Kể chuyện 2D) ----------
// Đầu to tròn ~2,7 đầu, mặt trắng, mắt tròn hai vòng đồng tâm, má hồng,
// tóc đen mảng lớn, thân chữ nhật bo góc áo màu trơn, quần sẫm, tay que
// bàn tay tròn, vạch trắng dưới chân — phong cách truyện tranh mạng xã hội.
function drawFlat(ctx: CanvasRenderingContext2D, o: CharOpts, look: CharacterLook) {
  const s = o.scale;
  const female = look.gender === "female";
  const g = `${o.gesture} ${o.emotion}`.toLowerCase();
  const walking = /đi|chạy/.test(g);
  const jump = /nhảy mừng/.test(g) ? Math.abs(Math.sin(o.t * 6)) * 22 : 0;
  const bob = (walking ? Math.abs(Math.sin(o.t * 7)) * 7 : Math.sin(o.t * 2.2 + (hash(o.name) % 5)) * 2.4) + jump;
  const x = o.x + (o.speaking ? Math.sin(o.t * 5) * 2 * s : 0);
  const feetY = o.groundY - bob * s;
  const hipY = feetY - 148 * s;
  const shoulderY = feetY - 296 * s;
  const headR = 80 * s;
  const headCY = shoulderY - 86 * s;
  const ink = "#26221f";
  const hairHex = (HAIR_COLORS[look.hairColor % HAIR_COLORS.length] ?? HAIR_COLORS[0]!).hex;
  const shirtHex = (SHIRT_COLORS_2D[look.outfitColor % SHIRT_COLORS_2D.length] ?? SHIRT_COLORS_2D[0]!).hex;
  const pantsHex = (PANTS_COLORS[(look.pantsColor ?? 0) % PANTS_COLORS.length] ?? PANTS_COLORS[0]!).hex;
  const angry = /tức|giận|bực|nổi nóng/.test(g);
  const surprised = /ngạc nhiên|sốc|hốt hoảng|giật mình/.test(g);
  const sad = /buồn|khóc|thất vọng/.test(g);
  const crying = /khóc/.test(g);
  const worried = /lo lắng|lo\b|mệt|sợ/.test(g);
  const happy = /cười|vui|ấm áp|hiền|nhảy mừng/.test(g) && !angry;

  ctx.save();
  // bóng + vạch trắng dưới chân
  ctx.fillStyle = "rgba(0,0,0,.16)";
  ctx.beginPath(); ctx.ellipse(x, o.groundY + 8 * s, 78 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.9)";
  ctx.fillRect(x - 72 * s, o.groundY + 16 * s, 144 * s, 7 * s);

  const outline = (w = 5) => { ctx.strokeStyle = ink; ctx.lineWidth = w * s; ctx.lineJoin = "round"; ctx.stroke(); };

  // tóc sau (nữ tóc dài/bob/hai bên/đuôi ngựa)
  if (female && (look.hair === "long" || look.hair === "bob" || look.hair === "twin" || look.hair === "ponytail")) {
    ctx.fillStyle = hairHex;
    if (look.hair === "twin") {
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(x + side * 88 * s, headCY + 66 * s, 30 * s, 74 * s, side * 0.16, 0, Math.PI * 2);
        ctx.fill(); outline(4);
      }
    } else if (look.hair === "ponytail") {
      ctx.beginPath(); ctx.ellipse(x + 88 * s, headCY + 58 * s, 28 * s, 82 * s, 0.22, 0, Math.PI * 2);
      ctx.fill(); outline(4);
    } else {
      const hairBottom = look.hair === "long" ? hipY + 26 * s : shoulderY + 52 * s;
      rr(ctx, x - 90 * s, headCY - 72 * s, 180 * s, hairBottom - (headCY - 72 * s), 66 * s);
      ctx.fill(); outline(4.5);
    }
  }

  // quần dài sẫm hai ống + giày
  const legSwing = walking ? Math.sin(o.t * 7) * 26 * s : 0;
  ctx.fillStyle = pantsHex;
  rr(ctx, x - 68 * s + legSwing * 0.4, hipY - 8 * s, 62 * s, feetY - hipY - 4 * s, 12 * s); ctx.fill(); outline(4.5);
  rr(ctx, x + 6 * s - legSwing * 0.4, hipY - 8 * s, 62 * s, feetY - hipY - 4 * s, 12 * s); ctx.fill(); outline(4.5);
  ctx.fillStyle = ink;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * 37 * s + (side < 0 ? legSwing : -legSwing) * 0.55, feetY - 4 * s, 34 * s, 13 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // thân áo chữ nhật bo góc màu trơn
  ctx.fillStyle = shirtHex;
  rr(ctx, x - 76 * s, shoulderY, 152 * s, hipY - shoulderY + 14 * s, 26 * s);
  ctx.fill(); outline(5);
  if (look.accessory === 2 && !female) {
    // cà vạt nhỏ cho vai nam
    ctx.fillStyle = "#e63946";
    ctx.beginPath();
    ctx.moveTo(x - 11 * s, shoulderY + 8 * s); ctx.lineTo(x + 11 * s, shoulderY + 8 * s);
    ctx.lineTo(x + 7 * s, shoulderY + 74 * s); ctx.lineTo(x, shoulderY + 92 * s); ctx.lineTo(x - 7 * s, shoulderY + 74 * s);
    ctx.closePath(); ctx.fill(); outline(3.5);
  }

  // tay que mảnh + bàn tay tròn nhỏ
  const pose = poseFor(g, o.t, o.speaking, o.flip ? -1 : 1);
  const arm = (elbow: Pt, hand: Pt, side: number) => {
    limb(ctx, [
      [x + side * 68 * s, shoulderY + 30 * s],
      [x + elbow[0] * 0.86 * s, shoulderY + 16 * s + elbow[1] * s],
      [x + hand[0] * 0.86 * s, shoulderY + 16 * s + hand[1] * s],
    ], 13 * s, ink);
    ctx.fillStyle = "#fffaf2";
    ctx.beginPath();
    ctx.arc(x + hand[0] * 0.86 * s, shoulderY + 16 * s + hand[1] * s, 14 * s, 0, Math.PI * 2);
    ctx.fill(); outline(4);
  };
  arm(pose.le, pose.lh, -1);
  arm(pose.re, pose.rh, 1);

  // đầu to tròn mặt trắng
  ctx.fillStyle = "#fffaf2";
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.arc(x + side * (headR - 2 * s), headCY + 8 * s, 15 * s, 0, Math.PI * 2); ctx.fill(); outline(4);
  }
  ctx.beginPath(); ctx.arc(x, headCY, headR, 0, Math.PI * 2); ctx.fill(); outline(5.5);

  // má hồng
  ctx.fillStyle = "rgba(255,130,140,.5)";
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(x + side * 54 * s, headCY + 32 * s, 15 * s, 10 * s, 0, 0, Math.PI * 2); ctx.fill();
  }

  // mắt tròn to hai vòng đồng tâm
  const blink = (o.t * 0.5 + (hash(o.name) % 7) / 10) % 3.4 > 3.26;
  const lookDir = o.flip ? -1 : 1;
  for (const side of [-1, 1]) {
    const ex = x + side * 31 * s, ey = headCY + 2 * s;
    if (blink || (happy && !o.speaking && /cười/.test(g))) {
      ctx.strokeStyle = ink; ctx.lineWidth = 5 * s; ctx.lineCap = "round";
      ctx.beginPath();
      if (happy && !blink) ctx.arc(ex, ey + 6 * s, 17 * s, Math.PI * 1.12, Math.PI * 1.88);
      else { ctx.moveTo(ex - 17 * s, ey); ctx.lineTo(ex + 17 * s, ey); }
      ctx.stroke();
    } else {
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.ellipse(ex, ey, 24 * s, 28 * s, 0, 0, Math.PI * 2); ctx.fill(); outline(4.5);
      ctx.strokeStyle = ink; ctx.lineWidth = 3.5 * s;
      ctx.beginPath(); ctx.arc(ex + lookDir * 3 * s, ey + 2 * s, 13 * s, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.arc(ex + lookDir * 3 * s, ey + 2 * s, 6.5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(ex + lookDir * 3 * s - 2.5 * s, ey - 1 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill();
      if (angry) {
        ctx.strokeStyle = ink; ctx.lineWidth = 6 * s; ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ex - 24 * s, ey - 24 * s + (side < 0 ? 0 : 10 * s));
        ctx.lineTo(ex + 24 * s, ey - 24 * s + (side < 0 ? 10 * s : 0));
        ctx.stroke();
      }
    }
    // mày theo cảm xúc
    ctx.strokeStyle = ink; ctx.lineWidth = 5.5 * s; ctx.lineCap = "round";
    const bx = x + side * 31 * s, by = headCY - 42 * s;
    ctx.beginPath();
    if (angry) { ctx.moveTo(bx - side * 20 * s, by - 8 * s); ctx.lineTo(bx + side * 18 * s, by + 8 * s); }
    else if (sad || worried) { ctx.moveTo(bx - side * 19 * s, by + 7 * s); ctx.lineTo(bx + side * 19 * s, by - 7 * s); }
    else if (surprised) ctx.arc(bx, by + 8 * s, 19 * s, Math.PI * 1.15, Math.PI * 1.85);
    else ctx.arc(bx, by + 12 * s, 20 * s, Math.PI * 1.2, Math.PI * 1.8);
    ctx.stroke();
  }
  if (look.accessory === 1) {
    ctx.strokeStyle = ink; ctx.lineWidth = 4.5 * s;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc(x + side * 31 * s, headCY + 2 * s, 33 * s, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(x - 8 * s, headCY - 4 * s); ctx.lineTo(x + 8 * s, headCY - 4 * s); ctx.stroke();
  }
  // mũi chấm nhỏ
  ctx.fillStyle = ink;
  ctx.beginPath(); ctx.arc(x, headCY + 24 * s, 3.2 * s, 0, Math.PI * 2); ctx.fill();

  // miệng
  const my = headCY + 48 * s;
  ctx.strokeStyle = ink; ctx.lineWidth = 5 * s; ctx.lineCap = "round";
  if (angry && !o.speaking) {
    // nghiến răng
    ctx.fillStyle = "#fff";
    rr(ctx, x - 26 * s, my - 11 * s, 52 * s, 24 * s, 7 * s); ctx.fill(); outline(4.5);
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(x - 26 * s, my + 1 * s); ctx.lineTo(x + 26 * s, my + 1 * s);
    for (const dx of [-13, 0, 13]) { ctx.moveTo(x + dx * s, my - 11 * s); ctx.lineTo(x + dx * s, my + 13 * s); }
    ctx.stroke();
  } else if (o.speaking || surprised) {
    const open = o.speaking ? 9 + Math.abs(Math.sin(o.t * 10.5)) * 11 : 12;
    ctx.fillStyle = "#7c2d3e";
    ctx.beginPath(); ctx.ellipse(x, my, (surprised && !o.speaking ? 12 : 15) * s, open * s, 0, 0, Math.PI * 2);
    ctx.fill(); outline(4);
    ctx.fillStyle = "#ef6aa5";
    ctx.beginPath(); ctx.ellipse(x, my + open * 0.45 * s, 9 * s, open * 0.4 * s, 0, 0, Math.PI); ctx.fill();
  } else if (happy) {
    ctx.fillStyle = "#7c2d3e";
    ctx.beginPath(); ctx.arc(x, my - 8 * s, 20 * s, Math.PI * 0.08, Math.PI * 0.92); ctx.closePath(); ctx.fill(); outline(4);
  } else if (sad) {
    ctx.beginPath(); ctx.arc(x, my + 16 * s, 16 * s, Math.PI * 1.18, Math.PI * 1.82); ctx.stroke();
  } else if (worried) {
    ctx.beginPath();
    for (let i = 0; i <= 4; i++) {
      const px = x - 16 * s + i * 8 * s, py = my + (i % 2 ? -4 : 4) * s;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else {
    // ngơ ngác: miệng ngang nhỏ
    ctx.beginPath(); ctx.moveTo(x - 11 * s, my); ctx.lineTo(x + 11 * s, my); ctx.stroke();
  }

  // gân giận đỏ trên trán
  if (angry) {
    const vx = x + 52 * s, vy = headCY - 56 * s;
    ctx.strokeStyle = "#e63946"; ctx.lineWidth = 6 * s; ctx.lineCap = "round";
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as [number, number][]) {
      ctx.beginPath();
      ctx.moveTo(vx + dx * 5 * s, vy + dy * 5 * s);
      ctx.quadraticCurveTo(vx + dx * 15 * s - dy * 7 * s, vy + dy * 15 * s + dx * 7 * s, vx + dx * 20 * s, vy + dy * 20 * s);
      ctx.stroke();
    }
  }
  // giọt mồ hôi khi lo lắng / mệt / hốt hoảng
  if (worried || surprised) {
    const dx = x + headR + 12 * s, dy = headCY - 34 * s + Math.sin(o.t * 6) * 5 * s;
    ctx.fillStyle = "#6ec6e8";
    ctx.beginPath();
    ctx.moveTo(dx, dy - 18 * s);
    ctx.quadraticCurveTo(dx + 13 * s, dy + 8 * s, dx, dy + 16 * s);
    ctx.quadraticCurveTo(dx - 13 * s, dy + 8 * s, dx, dy - 18 * s);
    ctx.fill(); outline(3.5);
  }
  // nước mắt khi khóc
  if (crying) {
    ctx.fillStyle = "#6ec6e8";
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const ty = headCY + 30 * s + ((o.t * 130 + i * 34) % 100) * s;
        ctx.beginPath();
        ctx.ellipse(x + side * 40 * s, ty, 6 * s, 10 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // tóc trước mảng lớn
  ctx.fillStyle = hairHex;
  const fringe = (depth: number) => {
    ctx.beginPath();
    ctx.arc(x, headCY, headR + 3 * s, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(x + headR * 0.55, headCY - depth * s, x + headR * 0.28, headCY - (depth + 12) * s);
    ctx.quadraticCurveTo(x, headCY - depth * 0.55 * s, x - headR * 0.3, headCY - (depth + 10) * s);
    ctx.quadraticCurveTo(x - headR * 0.62, headCY - depth * s, x - headR - 3 * s, headCY - 6 * s);
    ctx.closePath(); ctx.fill(); outline(4.5);
  };
  if (female) {
    fringe(46);
    if (look.hair === "bun") {
      ctx.beginPath(); ctx.arc(x, headCY - headR - 14 * s, 30 * s, 0, Math.PI * 2); ctx.fill(); outline(4.5);
    }
    if (look.accessory === 2) {
      // nơ đỏ
      ctx.fillStyle = "#e63946";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + 52 * s + side * 17 * s, headCY - 66 * s, 19 * s, 12 * s, side * 0.5, 0, Math.PI * 2);
        ctx.fill(); outline(3.5);
      }
      ctx.beginPath(); ctx.arc(x + 52 * s, headCY - 66 * s, 8 * s, 0, Math.PI * 2); ctx.fill(); outline(3.5);
    }
  } else if (look.hair === "spiky") {
    ctx.beginPath();
    const spikes = 7;
    ctx.moveTo(x - headR - 2 * s, headCY - 18 * s);
    for (let i = 0; i <= spikes; i++) {
      const px = x - headR + (2 * headR * i) / spikes;
      const topY = headCY - headR - (i % 2 === 0 ? 34 : 6) * s - Math.sin((i / spikes) * Math.PI) * 16 * s;
      ctx.lineTo(px, topY);
      if (i < spikes) ctx.lineTo(px + headR / spikes, headCY - headR + 8 * s);
    }
    ctx.lineTo(x + headR + 2 * s, headCY - 18 * s);
    ctx.quadraticCurveTo(x + headR * 0.5, headCY - 52 * s, x, headCY - 44 * s);
    ctx.quadraticCurveTo(x - headR * 0.55, headCY - 54 * s, x - headR - 2 * s, headCY - 18 * s);
    ctx.closePath(); ctx.fill(); outline(4.5);
  } else if (look.hair === "buzz") {
    ctx.beginPath();
    ctx.arc(x, headCY, headR + 2 * s, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(x, headCY - headR * 0.72, x - headR - 2 * s, headCY - 14 * s);
    ctx.closePath(); ctx.fill(); outline(4);
  } else if (look.hair === "wavy") {
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (1.08 + i * 0.17);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * headR * 0.92, headCY + Math.sin(a) * headR * 0.92, 30 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    fringe(40);
  } else if (look.hair === "sidepart") {
    ctx.beginPath();
    ctx.arc(x, headCY, headR + 3 * s, Math.PI * 1.0, Math.PI * 2.0);
    ctx.quadraticCurveTo(x + headR * 0.7, headCY - 66 * s, x + headR * 0.1, headCY - 52 * s);
    ctx.quadraticCurveTo(x - headR * 0.5, headCY - 34 * s, x - headR - 3 * s, headCY - 4 * s);
    ctx.closePath(); ctx.fill(); outline(4.5);
  } else {
    fringe(52); // ngắn gọn / bổ luống
  }
  ctx.restore();
}

function drawStick(ctx: CanvasRenderingContext2D, o: CharOpts, look: CharacterLook) {
  const s = o.scale;
  const female = look.gender === "female";
  const g = `${o.gesture} ${o.emotion}`.toLowerCase();
  const walking = /đi|chạy/.test(g);
  const bob = walking ? Math.abs(Math.sin(o.t * 7)) * 8 : Math.sin(o.t * 2) * 2.5;
  const x = o.x;
  const feetY = o.groundY - bob * s;
  const hipY = feetY - 185 * s;
  const shoulderY = feetY - 318 * s;
  const headR = 54 * s;
  const headY = shoulderY - headR - 16 * s;
  const ink = "#26221f";
  const outfitHex = (OUTFIT_COLORS[look.outfitColor % OUTFIT_COLORS.length] ?? OUTFIT_COLORS[0]!).hex;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,.15)";
  ctx.beginPath(); ctx.ellipse(x, o.groundY + 7 * s, 64 * s, 11 * s, 0, 0, Math.PI * 2); ctx.fill();
  const swing = walking ? Math.sin(o.t * 7) * 44 * s : 30 * s;
  limb(ctx, [[x, hipY], [x - swing * 0.5, (hipY + feetY) / 2], [x - swing, feetY]], 10 * s, ink);
  limb(ctx, [[x, hipY], [x + swing * 0.5, (hipY + feetY) / 2], [x + swing, feetY]], 10 * s, ink);
  if (female) {
    ctx.fillStyle = outfitHex;
    ctx.beginPath();
    ctx.moveTo(x - 34 * s, hipY - 26 * s); ctx.lineTo(x + 34 * s, hipY - 26 * s);
    ctx.lineTo(x + 52 * s, hipY + 42 * s); ctx.lineTo(x - 52 * s, hipY + 42 * s);
    ctx.closePath(); ctx.fill();
  }
  limb(ctx, [[x, hipY], [x, shoulderY]], 13 * s, outfitHex);
  const pose = poseFor(g, o.t, o.speaking, o.flip ? -1 : 1);
  const arm = (elbow: Pt, hand: Pt) => {
    limb(ctx, [
      [x, shoulderY + 18 * s],
      [x + elbow[0] * 0.82 * s, shoulderY + elbow[1] * s],
      [x + hand[0] * 0.82 * s, shoulderY + hand[1] * s],
    ], 10 * s, ink);
  };
  arm(pose.le, pose.lh);
  arm(pose.re, pose.rh);
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(x, headY, headR, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 8 * s; ctx.stroke();
  // tóc que
  ctx.strokeStyle = (HAIR_COLORS[look.hairColor % HAIR_COLORS.length] ?? HAIR_COLORS[0]!).hex;
  ctx.lineWidth = 9 * s; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(x, headY - 6 * s, headR - 4 * s, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  if (female && look.hair === "bun") {
    ctx.beginPath(); ctx.arc(x, headY - headR - 10 * s, 16 * s, 0, Math.PI * 2); ctx.stroke();
  } else if (female) {
    ctx.beginPath(); ctx.moveTo(x - headR + 6 * s, headY - 16 * s); ctx.lineTo(x - headR - 4 * s, headY + 44 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + headR - 6 * s, headY - 16 * s); ctx.lineTo(x + headR + 4 * s, headY + 44 * s); ctx.stroke();
  }
  // mặt que
  const sad = /buồn|khóc|lo|mệt/.test(g);
  const blink = (o.t * 0.55) % 3.6 > 3.45;
  ctx.fillStyle = ink; ctx.strokeStyle = ink;
  for (const side of [-1, 1]) {
    if (blink) {
      ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.moveTo(x + side * 19 * s - 8 * s, headY); ctx.lineTo(x + side * 19 * s + 8 * s, headY); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(x + side * 19 * s, headY - 2 * s, 5.5 * s, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.lineWidth = 5 * s;
  if (o.speaking) {
    const open = 4 + Math.abs(Math.sin(o.t * 10.5)) * 8;
    ctx.beginPath(); ctx.ellipse(x, headY + 24 * s, 9 * s, open * s, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (sad) {
    ctx.beginPath(); ctx.arc(x, headY + 36 * s, 14 * s, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(x, headY + 12 * s, 16 * s, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  }
  ctx.fillStyle = "rgba(255,130,140,.4)";
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(x + side * 32 * s, headY + 16 * s, 9 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** Xem trước một nhân vật trong thẻ nhân vật (nền trung tính). */
export function drawCharacterPreview(
  ctx: CanvasRenderingContext2D, W: number, H: number,
  name: string, desc: string, look: CharacterLook, kind: Kind, t: number,
) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#fdf6e9");
  grad.addColorStop(1, "#f3e2c8");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,107,74,.14)";
  ctx.beginPath(); ctx.arc(W / 2, H * 0.44, W * 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(217,142,26,.2)";
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.94, W * 0.36, H * 0.035, 0, 0, Math.PI * 2); ctx.fill();
  // chu kỳ biểu cảm/cử chỉ ngắn để kiểm tra mặt không méo
  const phase = Math.floor(t / 2.4) % 4;
  const demo = (kind === "ke_2d"
    ? [
        { emotion: "ngơ ngác", gesture: "vẫy tay", speaking: false },
        { emotion: "ngạc nhiên", gesture: "chỉ tay", speaking: true },
        { emotion: "tức giận", gesture: "khoanh tay", speaking: false },
        { emotion: "lo lắng", gesture: "kéo tay", speaking: true },
      ]
    : [
        { emotion: "cười", gesture: "vẫy tay", speaking: false },
        { emotion: "nghiêm túc", gesture: "chỉ tay", speaking: true },
        { emotion: "lo lắng", gesture: "khoanh tay", speaking: false },
        { emotion: "cười", gesture: "", speaking: true },
      ])[phase] ?? { emotion: "cười", gesture: "", speaking: false };
  drawCharacter(ctx, {
    name, desc, x: W / 2, groundY: H * 0.94, scale: H / 565,
    emotion: demo.emotion, gesture: demo.gesture, speaking: demo.speaking,
    t, kind: kind === "ve_tay" ? "anime" : kind, flip: false, look,
  });
}

export interface DrawOpts {
  kind: Kind;
  subtitles: boolean;
  brand: string;
  characters?: Record<string, CharacterLook>;
  bubble?: boolean; // bong bóng thoại trên đầu người nói (Kể chuyện 2D)
}

export function drawFrame(ctx: CanvasRenderingContext2D, W: number, H: number, parsed: Parsed, t: number, opts: DrawOpts) {
  const { beat, progress, local } = beatAt(parsed, Math.min(t, Math.max(0, parsed.totalSec - 0.001)));
  const u = W / 720;
  ctx.clearRect(0, 0, W, H);

  if (opts.kind === "ve_tay") {
    drawVeTay(ctx, W, H, parsed, beat, progress, t, opts);
    return;
  }

  drawBackground(ctx, W, H, beat.scene, t, opts.kind);

  // chuyển cảnh mờ dần đầu câu
  const cast = beat.scene.cast.length > 0 ? beat.scene.cast : parsed.roles.slice(0, 1).map((r) => r.name);
  const groundY = opts.kind === "ke_2d" && H > W ? H * 0.76 : H * 0.8;
  const dramatic = opts.kind === "kich_tinh";
  const baseScale = (H / 1280) * (dramatic ? 1.14 : 1.02) * (cast.length >= 3 ? 0.85 : 1);
  const zoom = dramatic ? 1 + progress * 0.06 : 1 + Math.sin(t * 0.25) * 0.012;

  if (beat.type === "title" || beat.type === "end") {
    // nhân vật xếp hàng dưới, chữ lớn trên
    const n = Math.max(1, Math.min(4, cast.length || 1));
    for (let i = 0; i < n; i++) {
      const name = cast[i] ?? "Nhân vật";
      const role = parsed.roles.find((r) => r.name === name);
      drawCharacter(ctx, {
        name, desc: role?.desc ?? "", x: W * (0.5 + (i - (n - 1) / 2) * 0.27), groundY: H * 0.86,
        scale: baseScale * 0.92, emotion: "cười", gesture: i === 0 ? "vẫy tay" : "", speaking: false,
        t, kind: opts.kind, flip: i % 2 === 1, look: opts.characters?.[name],
      });
    }
    if (opts.kind === "ke_2d") {
      // nhãn TẬP đỏ bo góc + tiêu đề tập chữ trắng viền đen kiểu giật tít
      const big2 = beat.type === "title" ? parsed.title : (beat.big ?? "");
      const small2 = beat.type === "title" ? "" : (beat.small ?? "");
      ctx.textAlign = "center";
      let ty = H * 0.075;
      if (beat.type === "title" && parsed.episode) {
        const label = `TẬP ${parsed.episode}`.toUpperCase();
        ctx.font = `900 ${Math.round(40 * u)}px "Be Vietnam Pro", sans-serif`;
        const lw = ctx.measureText(label).width + 56 * u;
        ctx.fillStyle = "#e63946";
        rr(ctx, W / 2 - lw / 2, ty, lw, 64 * u, 18 * u); ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 4 * u; ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.fillText(label, W / 2, ty + 45 * u);
        ty += 92 * u;
      }
      let size2 = 62 * u;
      ctx.font = `900 ${Math.round(size2)}px "Be Vietnam Pro", sans-serif`;
      let lines2 = wrap(ctx, big2, W * 0.88);
      while (lines2.length > 3 && size2 > 34 * u) {
        size2 -= 6 * u;
        ctx.font = `900 ${Math.round(size2)}px "Be Vietnam Pro", sans-serif`;
        lines2 = wrap(ctx, big2, W * 0.88);
      }
      const reveal2 = Math.min(1, local / 0.7);
      ctx.save();
      ctx.globalAlpha = reveal2;
      ctx.lineJoin = "round";
      lines2.forEach((ln, i) => {
        const ly = ty + size2 + i * size2 * 1.16;
        ctx.strokeStyle = "#26221f"; ctx.lineWidth = 10 * u;
        ctx.strokeText(ln, W / 2, ly);
        ctx.fillStyle = "#fff";
        ctx.fillText(ln, W / 2, ly);
      });
      if (small2) {
        ctx.font = `800 ${Math.round(36 * u)}px "Be Vietnam Pro", sans-serif`;
        wrap(ctx, small2, W * 0.84).slice(0, 2).forEach((ln, i) => {
          const ly = ty + size2 + lines2.length * size2 * 1.16 + 14 * u + i * 46 * u;
          ctx.strokeStyle = "#26221f"; ctx.lineWidth = 8 * u;
          ctx.strokeText(ln, W / 2, ly);
          ctx.fillStyle = "#ffd94d";
          ctx.fillText(ln, W / 2, ly);
        });
      }
      ctx.restore();
    } else {
    ctx.fillStyle = "rgba(23,16,12,.45)";
    ctx.fillRect(0, 0, W, H * 0.42);
    const big = beat.type === "title" ? parsed.title : (beat.big ?? "");
    const small = beat.type === "title" ? KIND_LABEL[opts.kind] : (beat.small ?? "");
    ctx.textAlign = "center";
    ctx.fillStyle = "#f2b544";
    ctx.font = `800 ${Math.round(30 * u)}px "Be Vietnam Pro", sans-serif`;
    if (beat.type === "title") ctx.fillText("XƯỞNG VIDEO", W / 2, H * 0.09);
    ctx.fillStyle = "#fff7e8";
    let size = 64 * u;
    ctx.font = `800 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
    let lines = wrap(ctx, big, W * 0.86);
    while (lines.length > 3 && size > 34 * u) {
      size -= 6 * u;
      ctx.font = `800 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
      lines = wrap(ctx, big, W * 0.86);
    }
    const reveal = Math.min(1, local / 0.7);
    ctx.save();
    ctx.globalAlpha = reveal;
    lines.forEach((ln, i) => ctx.fillText(ln, W / 2, H * 0.17 + i * size * 1.18));
    if (small) {
      ctx.fillStyle = "#ffd9a8";
      ctx.font = `600 ${Math.round(34 * u)}px "Be Vietnam Pro", sans-serif`;
      wrap(ctx, small, W * 0.84).forEach((ln, i) => ctx.fillText(ln, W / 2, H * 0.17 + lines.length * size * 1.18 + 26 * u + i * 42 * u));
    }
    ctx.restore();
    }
  } else if (beat.type === "board") {
    // bảng số liệu chiếm giữa, nhân vật nhỏ góc dưới
    const rows = beat.boardRows ?? [];
    const bw = W * 0.86, bx = W * 0.07, by = H * 0.12;
    const bh = (150 + rows.length * 84) * u;
    ctx.fillStyle = "rgba(255,250,238,.97)";
    rr(ctx, bx, by, bw, bh, 22 * u); ctx.fill();
    ctx.strokeStyle = "#e8d9bd"; ctx.lineWidth = 3 * u; ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#2b2118";
    ctx.font = `800 ${Math.round(40 * u)}px "Be Vietnam Pro", sans-serif`;
    wrap(ctx, beat.boardTitle ?? "Bảng", bw * 0.9).slice(0, 2).forEach((ln, i) => ctx.fillText(ln, W / 2, by + (58 + i * 46) * u));
    if (beat.boardNote) {
      ctx.fillStyle = "#8a7a63";
      ctx.font = `500 ${Math.round(26 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText(beat.boardNote, W / 2, by + 108 * u);
    }
    rows.forEach((row, i) => {
      const ry = by + (168 + i * 84) * u;
      const shown = progress > (i + 0.4) / (rows.length + 0.6);
      ctx.globalAlpha = shown ? 1 : 0.12;
      ctx.textAlign = "left";
      ctx.fillStyle = "#2b2118";
      ctx.font = `600 ${Math.round(34 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText(row.label, bx + 36 * u, ry);
      ctx.textAlign = "right";
      const neg = row.value.trim().startsWith("-");
      ctx.fillStyle = neg ? "#d64545" : "#1d9e75";
      ctx.font = `800 ${Math.round(38 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText(row.value, bx + bw - 36 * u, ry);
      ctx.strokeStyle = "#eadfc8"; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.moveTo(bx + 36 * u, ry + 24 * u); ctx.lineTo(bx + bw - 36 * u, ry + 24 * u); ctx.stroke();
      ctx.globalAlpha = 1;
    });
    const name = cast[0] ?? "Nhân vật";
    const role = parsed.roles.find((r) => r.name === name);
    drawCharacter(ctx, {
      name, desc: role?.desc ?? "", x: W * 0.5, groundY: H * 0.88, scale: baseScale * 0.8,
      emotion: beat.emotion, gesture: beat.gesture || "đưa tay", speaking: false, t, kind: opts.kind, flip: false, look: opts.characters?.[name],
    });
  } else {
    const n = Math.max(1, Math.min(4, cast.length));
    if (opts.kind === "ke_2d" && n >= 3) {
      // nhân vật phụ nhỏ phía sau khi đông người
      for (const [ei, ex] of [[0, 0.35], [1, 0.65]] as [number, number][]) {
        drawCharacter(ctx, {
          name: `Phụ ${ei + 1}`, desc: ei ? "công nhân nữ" : "công nhân nam",
          x: W * ex, groundY: groundY - H * 0.022, scale: baseScale * 0.52,
          emotion: "ngơ ngác", gesture: "", speaking: false,
          t: t + ei * 1.3, kind: opts.kind, flip: ei === 1,
          look: { ...defaultLook(`Phụ ${ei + 1}`, ei ? "công nhân nữ" : "công nhân nam", ei + 3, "ke_2d"), outfitColor: ei ? 5 : 3 },
        });
      }
    }
    let speakerX = -1;
    let speakerScale = baseScale;
    for (let i = 0; i < n; i++) {
      const name = cast[i] ?? "Nhân vật";
      const role = parsed.roles.find((r) => r.name === name);
      const isSpeaker = beat.speaker === name;
      const isFocus = beat.speaker ? isSpeaker : i === 0;
      const spread = n === 1 ? 0 : n === 2 ? 0.34 : 0.27;
      const x = W * (0.5 + (i - (n - 1) / 2) * spread) + (isFocus && n > 1 ? (i < n / 2 ? W * 0.03 : -W * 0.03) : 0);
      ctx.save();
      if (!isFocus && beat.speaker) ctx.globalAlpha = 0.82;
      drawCharacter(ctx, {
        name, desc: role?.desc ?? "", x, groundY,
        scale: baseScale * zoom * (isFocus ? 1.06 : 0.94),
        emotion: isFocus ? beat.emotion : "",
        gesture: isFocus ? beat.gesture : "",
        speaking: isSpeaker,
        t: t + i * 0.7, kind: opts.kind, flip: i >= n / 2 && n > 1, look: opts.characters?.[name],
      });
      ctx.restore();
      if (isSpeaker) { speakerX = x; speakerScale = baseScale * zoom * 1.06; }
      // tên vai
      ctx.textAlign = "center";
      ctx.font = `700 ${Math.round(25 * u)}px "Be Vietnam Pro", sans-serif`;
      const tw = ctx.measureText(name).width + 30 * u;
      ctx.fillStyle = isSpeaker ? "#ff6b4a" : "rgba(23,16,12,.55)";
      rr(ctx, x - tw / 2, groundY + 22 * u, tw, 38 * u, 19 * u); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(name, x, groundY + 48 * u);
    }
    if (opts.kind === "ke_2d" && opts.bubble !== false && beat.speaker && speakerX >= 0 && beat.text) {
      // bong bóng thoại trắng bo góc viền đen trên đầu người nói
      ctx.font = `800 ${Math.round(34 * u)}px "Be Vietnam Pro", sans-serif`;
      const lines = wrap(ctx, beat.text, W * 0.58).slice(0, 3);
      const textW = Math.max(...lines.map((ln) => ctx.measureText(ln).width));
      const bw = textW + 52 * u;
      const bh = lines.length * 44 * u + 34 * u;
      const headTop = groundY - 464 * speakerScale;
      const bx = Math.max(W * 0.03, Math.min(W * 0.97 - bw, speakerX - bw / 2));
      const by = Math.max(H * 0.04, headTop - bh - 30 * u);
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#26221f"; ctx.lineWidth = 4.5 * u; ctx.lineJoin = "round";
      ctx.beginPath();
      const tailX = Math.max(bx + 34 * u, Math.min(bx + bw - 34 * u, speakerX));
      ctx.moveTo(tailX - 16 * u, by + bh - 2 * u);
      ctx.lineTo(speakerX, headTop - 6 * u);
      ctx.lineTo(tailX + 16 * u, by + bh - 2 * u);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      rr(ctx, bx, by, bw, bh, 24 * u); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#26221f"; ctx.textAlign = "center";
      lines.forEach((ln, i) => ctx.fillText(ln, bx + bw / 2, by + 52 * u + i * 44 * u));
    }
    if (dramatic) {
      const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, H * 0.62);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(10,0,0,.5)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#e63946";
      ctx.fillRect(0, 0, W, 10 * u);
      ctx.fillRect(0, H - 10 * u, W, 10 * u);
    }
  }

  if (opts.subtitles && beat.type !== "title") {
    drawSubtitle(ctx, W, H, beat, progress, u, opts.kind === "ke_2d" && H > W);
  }
  if (opts.brand) {
    ctx.textAlign = "right";
    ctx.font = `700 ${Math.round(24 * u)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 6 * u;
    ctx.fillText(opts.brand, W - 26 * u, 44 * u);
    ctx.shadowBlur = 0;
  }
  // chuyển cảnh mượt: mờ dần vào đầu mỗi câu/cảnh
  if (local < 0.38) {
    ctx.fillStyle = `rgba(12,10,24,${(1 - local / 0.38) * 0.5})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawSubtitle(ctx: CanvasRenderingContext2D, W: number, H: number, beat: Beat, progress: number, u: number, safeZone = false) {
  const text = beat.type === "end" ? (beat.small || beat.big || "") : beat.text;
  if (!text) return;
  // Vùng an toàn TikTok (video dọc Kể chuyện 2D): phụ đề kết thúc trên mốc
  // ~72% chiều cao khung, chừa lề phải cho cột nút Thích/Bình luận/Lưu.
  const boxX = safeZone ? W * 0.04 : W * 0.05;
  const boxW = safeZone ? W * 0.78 : W * 0.9;
  let fontSize = safeZone ? 37 : 40;
  ctx.font = `700 ${Math.round(fontSize * u)}px "Be Vietnam Pro", sans-serif`;
  let lines = wrap(ctx, text, boxW - 44 * u);
  // Câu dài: giảm dần cỡ chữ tới khi vừa 3 dòng, hộp mở rộng lên trên nhưng
  // vẫn kết thúc tại mốc 72% — không cắt mất chữ phụ đề.
  while (safeZone && lines.length > 3 && fontSize > 26) {
    fontSize -= 3;
    ctx.font = `700 ${Math.round(fontSize * u)}px "Be Vietnam Pro", sans-serif`;
    lines = wrap(ctx, text, boxW - 44 * u);
  }
  if (!safeZone) lines = lines.slice(0, 3);
  const lh = (safeZone ? fontSize + 11 : 52) * u;
  const boxH = lines.length * lh + 34 * u;
  const boxY = safeZone ? H * 0.72 - boxH : H - boxH - H * 0.035;
  ctx.fillStyle = "rgba(15,10,8,.78)";
  rr(ctx, boxX, boxY, boxW, boxH, 20 * u); ctx.fill();
  if (beat.speaker) {
    ctx.font = `800 ${Math.round(24 * u)}px "Be Vietnam Pro", sans-serif`;
    const tw = ctx.measureText(beat.speaker).width + 28 * u;
    ctx.fillStyle = "#ff6b4a";
    rr(ctx, boxX + 24 * u, boxY - 20 * u, tw, 40 * u, 20 * u); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center";
    ctx.fillText(beat.speaker, boxX + 24 * u + tw / 2, boxY + 7 * u);
  }
  // tô vàng từ đang đọc
  const words = text.split(/\s+/).filter(Boolean);
  const active = Math.floor(progress * words.length);
  ctx.font = `700 ${Math.round(fontSize * u)}px "Be Vietnam Pro", sans-serif`;
  ctx.textAlign = "left";
  let wi = 0;
  lines.forEach((ln, li) => {
    const lineWords = ln.split(/\s+/).filter(Boolean);
    const lineW = ctx.measureText(ln).width;
    let x = boxX + (boxW - lineW) / 2;
    const y = boxY + (lh + 12 * u) + li * lh;
    for (const w of lineWords) {
      ctx.fillStyle = wi === active ? "#ffd94d" : "#fff7e8";
      ctx.fillText(w, x, y);
      x += ctx.measureText(`${w} `).width;
      wi++;
    }
  });
}

function drawVeTay(ctx: CanvasRenderingContext2D, W: number, H: number, parsed: Parsed, beat: Beat, progress: number, t: number, opts: DrawOpts) {
  const u = W / 720;
  ctx.fillStyle = "#fffdf4";
  ctx.fillRect(0, 0, W, H);
  // dòng kẻ mờ như vở
  ctx.strokeStyle = "rgba(91,141,239,.16)"; ctx.lineWidth = 2 * u;
  for (let y = H * 0.08; y < H; y += 64 * u) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(230,57,70,.35)";
  ctx.beginPath(); ctx.moveTo(W * 0.09, 0); ctx.lineTo(W * 0.09, H); ctx.stroke();

  if (beat.type === "title") {
    ctx.textAlign = "center";
    ctx.fillStyle = "#ff6b4a";
    ctx.font = `800 ${Math.round(30 * u)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillText("VẼ TAY · XƯỞNG VIDEO", W / 2, H * 0.16);
    ctx.fillStyle = "#26221f";
    let size = 66 * u;
    ctx.font = `800 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
    let lines = wrap(ctx, parsed.title, W * 0.8);
    while (lines.length > 4 && size > 36 * u) {
      size -= 6 * u;
      ctx.font = `800 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
      lines = wrap(ctx, parsed.title, W * 0.8);
    }
    lines.forEach((ln, i) => ctx.fillText(ln, W / 2, H * 0.3 + i * size * 1.2));
    // gạch chân vẽ tay
    const uw = W * 0.5 * Math.min(1, progress * 1.6);
    ctx.strokeStyle = "#f2b544"; ctx.lineWidth = 10 * u; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(W / 2 - W * 0.25, H * 0.3 + lines.length * size * 1.2);
    ctx.quadraticCurveTo(W / 2, H * 0.3 + lines.length * size * 1.2 + 12 * u, W / 2 - W * 0.25 + uw, H * 0.3 + lines.length * size * 1.2);
    ctx.stroke();
    drawDoodle(ctx, W / 2, H * 0.72, 120 * u, parsed.title, t);
  } else {
    const big = beat.big ?? "";
    const small = beat.small ?? "";
    const reveal = Math.min(1, progress * 2.2);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W * (0.12 + reveal * 0.88), H); ctx.clip();
    let y = H * 0.2;
    if (beat.num) {
      ctx.fillStyle = "#ff6b4a";
      ctx.beginPath(); ctx.arc(W * 0.2, y - 18 * u, 44 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(48 * u)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText(beat.num, W * 0.2, y);
      ctx.textAlign = "left";
      ctx.fillStyle = "#26221f";
      ctx.font = `800 ${Math.round(56 * u)}px "Be Vietnam Pro", sans-serif`;
      wrap(ctx, big, W * 0.62).slice(0, 3).forEach((ln, i) => ctx.fillText(ln, W * 0.3, y + i * 68 * u));
      y += 190 * u;
    } else {
      ctx.textAlign = "center";
      ctx.fillStyle = "#26221f";
      let size = 72 * u;
      ctx.font = `800 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
      let lines = wrap(ctx, big, W * 0.82);
      while (lines.length > 3 && size > 40 * u) {
        size -= 6 * u;
        ctx.font = `800 ${Math.round(size)}px "Be Vietnam Pro", sans-serif`;
        lines = wrap(ctx, big, W * 0.82);
      }
      lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + i * size * 1.18));
      y += lines.length * size * 1.18 + 30 * u;
    }
    if (small) {
      ctx.textAlign = "center";
      ctx.fillStyle = "#e56399";
      ctx.font = `700 ${Math.round(42 * u)}px "Be Vietnam Pro", sans-serif`;
      wrap(ctx, small, W * 0.82).slice(0, 2).forEach((ln, i) => ctx.fillText(ln, W / 2, y + i * 54 * u));
      y += 110 * u;
    }
    ctx.restore();
    drawDoodle(ctx, W / 2, Math.min(H * 0.62, y + 130 * u), 105 * u, `${big} ${beat.text}`, t);
    // bàn tay/bút vẽ
    if (progress < 0.55) {
      const px = W * (0.14 + reveal * 0.72);
      const py = H * 0.24 + Math.sin(t * 10) * 8 * u;
      ctx.save();
      ctx.translate(px, py); ctx.rotate(0.7);
      ctx.fillStyle = "#f2b544";
      rr(ctx, -12 * u, -110 * u, 24 * u, 110 * u, 8 * u); ctx.fill();
      ctx.fillStyle = "#26221f";
      ctx.beginPath(); ctx.moveTo(-12 * u, 0); ctx.lineTo(12 * u, 0); ctx.lineTo(0, 30 * u); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  if (opts.subtitles && beat.type !== "title") drawSubtitle(ctx, W, H, beat, progress, u);
  if (opts.brand) {
    ctx.textAlign = "right";
    ctx.font = `700 ${Math.round(24 * u)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillStyle = "#8a7a63";
    ctx.fillText(opts.brand, W - 26 * u, 44 * u);
  }
}

function drawDoodle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, text: string, t: number) {
  const s = text.toLowerCase();
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 2) * 6);
  ctx.strokeStyle = "#26221f"; ctx.lineWidth = r * 0.07; ctx.lineCap = "round";
  if (/tiền|visa|chi phí|giá|lương|tiết kiệm|ngân hàng/.test(s)) {
    ctx.fillStyle = "#ffd94d";
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#b8860b"; ctx.textAlign = "center";
    ctx.font = `800 ${Math.round(r * 0.9)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillText("₫", 0, r * 0.32);
  } else if (/học|trường|thi|topik|tiếng|chứng chỉ|điểm/.test(s)) {
    ctx.fillStyle = "#5b8def";
    rr(ctx, -r * 0.75, -r * 0.55, r * 1.5, r * 1.1, r * 0.12); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#fff";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.25 + i * r * 0.3); ctx.lineTo(r * 0.5, -r * 0.25 + i * r * 0.3); ctx.stroke();
    }
  } else if (/bay|máy bay|du học|nước ngoài|hàn|đài|nhật/.test(s)) {
    ctx.fillStyle = "#7fd4ff";
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.95, r * 0.24, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.1, -r * 0.1); ctx.lineTo(-r * 0.5, -r * 0.75); ctx.lineTo(-r * 0.15, -r * 0.78); ctx.lineTo(r * 0.25, -r * 0.12); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (/việc|làm thêm|công việc|xưởng/.test(s)) {
    ctx.fillStyle = "#e56399";
    rr(ctx, -r * 0.8, -r * 0.35, r * 1.6, r * 0.95, r * 0.14); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#26221f";
    ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.34, Math.PI, 0); ctx.stroke();
  } else if (/nhà|gia đình|mẹ|quê/.test(s)) {
    ctx.fillStyle = "#fff2dd";
    ctx.fillRect(-r * 0.65, -r * 0.1, r * 1.3, r * 0.75); ctx.strokeRect(-r * 0.65, -r * 0.1, r * 1.3, r * 0.75);
    ctx.fillStyle = "#c0532f";
    ctx.beginPath(); ctx.moveTo(-r * 0.85, -r * 0.08); ctx.lineTo(0, -r * 0.8); ctx.lineTo(r * 0.85, -r * 0.08); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e63946";
    ctx.beginPath();
    ctx.moveTo(0, r * 0.42);
    ctx.bezierCurveTo(-r * 0.5, r * 0.05, -r * 0.22, -r * 0.3, 0, -r * 0.05);
    ctx.bezierCurveTo(r * 0.22, -r * 0.3, r * 0.5, r * 0.05, 0, r * 0.42);
    ctx.fill();
  } else if (/thời gian|năm|tháng|khi nào|lịch/.test(s)) {
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r * 0.48); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.36, r * 0.14); ctx.stroke();
  } else {
    // bóng đèn ý tưởng
    ctx.fillStyle = "#ffd94d";
    ctx.beginPath(); ctx.arc(0, -r * 0.12, r * 0.58, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#8a7a63";
    rr(ctx, -r * 0.22, r * 0.42, r * 0.44, r * 0.3, r * 0.08); ctx.fill();
    ctx.strokeStyle = "#f2b544";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t * 0.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.78, -r * 0.12 + Math.sin(a) * r * 0.78);
      ctx.lineTo(Math.cos(a) * r * 0.98, -r * 0.12 + Math.sin(a) * r * 0.98);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------- Nhạc nền tổng hợp ----------

export class MusicBox {
  private ctx: AudioContext | null = null;
  private ownCtx = true;
  private gain: GainNode | null = null;
  private timer: number | null = null;
  private step = 0;
  streamDest: MediaStreamAudioDestinationNode | null = null;

  start(
    withStream: boolean,
    dramatic: boolean,
    opts?: { ctx?: AudioContext; output?: AudioNode; volume?: number },
  ) {
    this.stop();
    if (opts?.ctx) {
      this.ctx = opts.ctx;
      this.ownCtx = false;
    } else {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.ownCtx = true;
    }
    void this.ctx.resume().catch(() => undefined);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = opts?.volume ?? 0.16;
    this.gain.connect(opts?.output ?? this.ctx.destination);
    if (withStream && !opts?.output) {
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.gain.connect(this.streamDest);
    }
    const chords = dramatic
      ? [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 196, 246.9]]
      : [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]];
    const playChord = () => {
      if (!this.ctx || !this.gain) return;
      const chord = chords[this.step % chords.length] ?? chords[0]!;
      const now = this.ctx.currentTime;
      chord.forEach((freq, i) => {
        if (!this.ctx || !this.gain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = i === 0 ? "sine" : "triangle";
        osc.frequency.value = freq * (i === 2 ? 2 : 1);
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.5 : 0.22, now + 0.25);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
        osc.connect(g); g.connect(this.gain);
        osc.start(now); osc.stop(now + 2.2);
      });
      // nốt giai điệu nhẹ
      const melody = [523.3, 587.3, 659.3, 587.3, 523.3, 440, 493.9, 523.3];
      const note = melody[this.step % melody.length] ?? 523.3;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = dramatic ? note / 2 : note;
      g.gain.setValueAtTime(0, now + 0.4);
      g.gain.linearRampToValueAtTime(0.18, now + 0.55);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
      osc.connect(g); g.connect(this.gain);
      osc.start(now + 0.4); osc.stop(now + 1.7);
      this.step++;
    };
    playChord();
    this.timer = window.setInterval(playChord, 2000);
  }

  stop() {
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    if (this.ctx && this.ownCtx) { void this.ctx.close().catch(() => undefined); }
    this.ctx = null;
    this.gain = null;
    this.streamDest = null;
    this.step = 0;
  }
}

// ---------- Giọng đọc ----------
// Chỉ hai giọng cố định: nam Hải Đăng của CIT Voice Studio (chạy offline),
// nữ Khánh Linh vi_north_female_khanh_linh_callbot qua Avibi (server ánh xạ).

export type VoiceGender = "male" | "female";

export const VOICE_LABEL: Record<VoiceGender, string> = {
  male: "Nam · Hải Đăng (CIT)",
  female: "Nữ · Khánh Linh",
};

const FEMALE_NAME_HINTS =
  /(^|\s)(linh|hoa|lan|mai|thu|hương|trang|vy|nhi|ngọc|thảo|phương|hà|hằng|uyên|quỳnh|tâm|duyên|kiều|loan|phượng|sen|cúc|đào|mận|bưởi)(\s|$)/i;

export function roleGender(name: string, desc: string): VoiceGender {
  const s = `${name} ${desc}`.toLowerCase();
  if (/(^|\s)(nam|anh trai|ông|cha|bố|chồng|tổng tài|phú ông|hoàng tử|chú|bác trai)(\s|$|,)/.test(s) && !isFemale(name, desc)) {
    return "male";
  }
  if (isFemale(name, desc) || FEMALE_NAME_HINTS.test(name)) return "female";
  return "male";
}

/** Câu chữ sẽ đưa cho provider đọc ở một beat. */
export function beatSpeechText(beat: Beat, parsed: Parsed): string {
  if (beat.type === "title") return parsed.title.trim();
  if (beat.type === "end") {
    return [beat.big, beat.small].filter(Boolean).join(". ").trim();
  }
  return beat.text.trim();
}

/** Giọng cho một beat: thoại theo vai, lời kể/mở/kết theo giọng kể đã chọn. */
export function beatVoiceGender(
  beat: Beat,
  parsed: Parsed,
  narrator: VoiceGender,
  overrides: Record<string, VoiceGender>,
): VoiceGender {
  if (!beat.speaker) return narrator;
  const override = overrides[beat.speaker];
  if (override) return override;
  const role = parsed.roles.find((r) => r.name === beat.speaker);
  return roleGender(beat.speaker, role?.desc ?? "");
}

export function voiceClipKey(text: string, gender: VoiceGender): string {
  return `${gender}\n${text}`;
}

/**
 * Canh lại độ dài từng beat theo độ dài giọng thật (giây) để phụ đề,
 * storyboard và file .srt khớp tiếng đọc. Beat chưa có giọng giữ nguyên.
 */
export function retimeWithVoice(
  parsed: Parsed,
  durations: ReadonlyMap<string, number>,
  narrator: VoiceGender,
  overrides: Record<string, VoiceGender>,
): Parsed {
  let changed = false;
  const beats = parsed.beats.map((beat) => {
    const text = beatSpeechText(beat, parsed);
    if (!text) return beat;
    const gender = beatVoiceGender(beat, parsed, narrator, overrides);
    const audioDur = durations.get(voiceClipKey(text, gender));
    if (!audioDur) return beat;
    const floor = beat.type === "board" ? 2.2 + (beat.boardRows?.length ?? 0) * 0.7 : 1.6;
    const dur = Math.max(floor, audioDur + 0.45);
    if (Math.abs(dur - beat.dur) < 0.01) return beat;
    changed = true;
    return { ...beat, dur };
  });
  if (!changed) return parsed;
  return { ...parsed, beats, totalSec: beats.reduce((a, b) => a + b.dur, 0) };
}
