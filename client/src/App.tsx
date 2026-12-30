import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
  EYE_COLORS, HAIR_COLORS, HAIR_LABELS, HAIR_STYLES_F, HAIR_STYLES_M,
  KIND_LABEL, MusicBox, OUTFIT_COLORS, OUTFIT_LABELS, PANTS_COLORS,
  SHIRT_COLORS_2D, VOICE_LABEL, beatAt,
  beatSpeechText, beatStart, beatVoiceGender, buildSrt, defaultLook,
  drawCharacterPreview, drawFrame, parseScript, retimeWithVoice,
  roleGender, variantLook, voiceClipKey,
  type Beat, type CharacterLook, type HairStyle, type Kind, type Orientation,
  type Outfit, type Parsed, type VoiceGender,
} from "./engine";
import { PROMPTS, SAMPLES } from "./samples";
import { fixRecordedDuration } from "./durationFix";

const FIELDS = actionFields<typeof Actions>();

const KIND_DESC: Record<Kind, string> = {
  anime: "Phim vẽ màu, nhiều vai nói chuyện",
  kich_tinh: "Phim ngắn gay cấn, cận cảnh",
  ke_chuyen: "Phim người que kể chuyện",
  ke_2d: "Nhân vật 2D đầu to, bong bóng thoại",
  ve_tay: "Bàn tay vẽ chữ lên bảng",
};

interface Settings {
  voice: boolean; music: boolean; subtitles: boolean; brand: string;
  bubble: boolean;
  narrator: VoiceGender;
  voiceOverrides: Record<string, VoiceGender>;
  characters: Record<string, CharacterLook>;
}

interface VoiceClip { url: string; dur: number }

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s} giây`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function slugName(title: string): string {
  return title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "video";
}


function CharPreview({ name, desc, look, kind }: { name: string; desc: string; look: CharacterLook; kind: Kind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const lookKey = JSON.stringify(look);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const parsedLook = JSON.parse(lookKey) as CharacterLook;
    const loop = (now: number) => {
      const canvas = ref.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        drawCharacterPreview(ctx, canvas.width, canvas.height, name, desc, parsedLook, kind, (now - start) / 1000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [name, desc, lookKey, kind]);
  return (
    <canvas ref={ref} width={440} height={560} className="block h-auto w-full rounded-2xl"
      aria-label={`Xem trước nhân vật ${name}`} />
  );
}

function Swatches({ label, colors, value, disabled, onPick }: {
  label: string; colors: { name: string; hex: string }[]; value: number;
  disabled: boolean; onPick: (i: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-24 shrink-0 text-xs font-semibold text-[var(--dim)]">{label}</span>
      {colors.map((c, i) => (
        <button key={c.name} type="button" disabled={disabled} title={c.name}
          aria-label={`${label}: ${c.name}`} aria-pressed={value === i}
          onClick={() => onPick(i)}
          className={`h-7 w-7 rounded-full border-2 disabled:opacity-40 ${value === i ? "border-[var(--accent)] scale-110" : "border-black/15"}`}
          style={{ backgroundColor: c.hex }} />
      ))}
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<Kind>("anime");
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [script, setScript] = useState(SAMPLES.anime.script);
  const [idea, setIdea] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [settings, setSettings] = useState<Settings>({
    voice: true, music: true, subtitles: true, brand: "", bubble: true,
    narrator: "female", voiceOverrides: {}, characters: {},
  });
  const [notice, setNotice] = useState("");
  const [playing, setPlaying] = useState(true);
  const [interacted, setInteracted] = useState(false);
  const [time, setTime] = useState(0);
  const [exporting, setExporting] = useState<number | null>(null);
  const [lastExport, setLastExport] = useState<{ url: string; name: string; sizeMb: string } | null>(null);
  const [voiceClips, setVoiceClips] = useState<Record<string, VoiceClip>>({});
  const [voiceBusy, setVoiceBusy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef(0);
  const playingRef = useRef(true);
  const lastBeatRef = useRef(-1);
  const musicRef = useRef<MusicBox | null>(null);
  const exportCancelRef = useRef(false);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceClipsRef = useRef(voiceClips);
  voiceClipsRef.current = voiceClips;
  const ensureVoicesRef = useRef<Promise<Record<string, VoiceClip>> | null>(null);

  const parsedRaw = useMemo(() => parseScript(script, kind), [script, kind]);
  const parsed = useMemo(() => {
    if (!settings.voice) return parsedRaw;
    const durations = new Map(Object.entries(voiceClips).map(([k, v]) => [k, v.dur]));
    return retimeWithVoice(parsedRaw, durations, settings.narrator, settings.voiceOverrides);
  }, [parsedRaw, voiceClips, settings.voice, settings.narrator, settings.voiceOverrides]);
  const parsedRef = useRef(parsed);
  parsedRef.current = parsed;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const kindRef = useRef(kind);
  kindRef.current = kind;
  const interactedRef = useRef(false);
  interactedRef.current = interacted;

  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects({}) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["projects"] });

  const save = useMutation({
    mutationFn: () => api.saveProject({
      id: projectId, title: parsed.title, kind, orientation, script,
      settings: JSON.stringify(settings),
    }),
    onSuccess: (r) => { setProjectId(r.id); setNotice(`Đã lưu dự án “${parsed.title}”.`); },
    onError: (e) => setNotice(`Chưa lưu được: ${e instanceof Error ? e.message : "lỗi không rõ"}`),
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteProject({ id }),
    onSuccess: (_r, id) => { if (id === projectId) setProjectId(null); setNotice("Đã xóa dự án."); },
    onError: () => setNotice("Chưa xóa được dự án."),
    onSettled: invalidate,
  });
  const write = useMutation({
    mutationFn: () => api.writeScript({ idea: idea.trim(), kind }),
    onSuccess: (r) => {
      setScript(r.script);
      setProjectId(null);
      seek(0);
      setNotice("Muse đã viết xong kịch bản ở Bước 2. Xem thử rồi bấm Dựng video.");
    },
    onError: (e) => setNotice(`Chưa viết được kịch bản: ${e instanceof Error ? e.message : "thử lại sau"}`),
  });
  const record = useMutation({
    mutationFn: (args: { format: string; durationSec: number }) => api.recordRender({
      projectId, title: parsed.title, kind, orientation, format: args.format, durationSec: args.durationSec,
    }),
    onError: () => {},
    onSettled: invalidate,
  });

  const stopVoiceAudio = useCallback(() => {
    const audio = voiceAudioRef.current;
    if (audio) { audio.pause(); audio.removeAttribute("src"); }
  }, []);

  const seek = useCallback((t: number) => {
    timeRef.current = Math.max(0, Math.min(t, parsedRef.current.totalSec));
    setTime(timeRef.current);
    lastBeatRef.current = -1;
    stopVoiceAudio();
  }, [stopVoiceAudio]);

  // Các câu cần giọng đọc (không trùng) của kịch bản hiện tại
  const voiceLines = useCallback((p: Parsed, s: Settings) => {
    const seen = new Map<string, { text: string; gender: VoiceGender }>();
    for (const beat of p.beats) {
      const text = beatSpeechText(beat, p);
      if (!text) continue;
      const gender = beatVoiceGender(beat, p, s.narrator, s.voiceOverrides);
      seen.set(voiceClipKey(text, gender), { text, gender });
    }
    return seen;
  }, []);

  const decodeDuration = useCallback(async (url: string): Promise<number> => {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return 0;
    const ctx = new AC();
    try {
      const decoded = await ctx.decodeAudioData(buf);
      return decoded.duration;
    } finally {
      void ctx.close().catch(() => undefined);
    }
  }, []);

  /**
   * Tải giọng đọc cho các câu còn thiếu (nữ Khánh Linh qua Avibi, nam Hải
   * Đăng qua CIT chạy offline): câu đã có trong bộ nhớ đệm trả ngay, câu
   * mới do Muse tổng hợp rồi lưu
   * lại, trang chờ và nhận dần từng câu. Trả về toàn bộ clip đã có.
   */
  const fetchVoiceLines = useCallback(
    async (wanted: Map<string, { text: string; gender: VoiceGender }>) => {
      const entries = [...wanted.entries()];
      const missing = entries.filter(([key]) => !voiceClipsRef.current[key]);
      if (missing.length === 0) return voiceClipsRef.current;
      const lines = missing.map(([, line]) => line);
      const absorb = async (clips: { ok: boolean; url: string | null }[]) => {
        const fresh: Record<string, VoiceClip> = {};
        await Promise.all(clips.map(async (clip, i) => {
          const entry = missing[i];
          if (!entry || voiceClipsRef.current[entry[0]]) return;
          if (clip.ok && clip.url) {
            const dur = await decodeDuration(clip.url).catch(() => 0);
            fresh[entry[0]] = { url: clip.url, dur };
          }
        }));
        if (Object.keys(fresh).length > 0) {
          const merged = { ...voiceClipsRef.current, ...fresh };
          voiceClipsRef.current = merged;
          setVoiceClips(merged);
        }
        return entries.filter(([key]) => voiceClipsRef.current[key]).length;
      };
      const first = await api.requestVoices({ lines });
      let ready = await absorb(first.clips);
      if (first.pending === 0) return voiceClipsRef.current;
      setNotice(
        `Muse đang tổng hợp giọng đọc cho ${first.pending} câu mới (đã có ${ready}/${entries.length}). ` +
        "Giữ trang mở, giọng sẽ tự vào khi xong; câu đã tải lần sau dùng lại ngay.",
      );
      const deadline = Date.now() + 12 * 60_000;
      while (Date.now() < deadline) {
        await new Promise((r) => window.setTimeout(r, 4000));
        const check = await api.checkVoices({ lines }).catch(() => null);
        if (check) {
          ready = await absorb(check.clips);
          if (check.pending === 0) break;
          setNotice(`Đang tổng hợp giọng đọc… đã có ${ready}/${entries.length} câu.`);
        }
        if (first.taskId) {
          const { status } = await api.voiceTaskStatus({ taskId: first.taskId }).catch(() => ({ status: "running" }));
          if (status === "failed" || status === "not_found") break;
          if (status === "completed") {
            const last = await api.checkVoices({ lines }).catch(() => null);
            if (last) ready = await absorb(last.clips);
            break;
          }
        }
      }
      return voiceClipsRef.current;
    },
    [decodeDuration],
  );

  const ensureVoices = useCallback((): Promise<Record<string, VoiceClip>> => {
    if (ensureVoicesRef.current) return ensureVoicesRef.current;
    const run = (async () => {
      const wanted = voiceLines(parsedRaw, settingsRef.current);
      if ([...wanted.keys()].every((k) => voiceClipsRef.current[k])) {
        return voiceClipsRef.current;
      }
      setVoiceBusy(true);
      try {
        const clips = await fetchVoiceLines(wanted);
        const ready = [...wanted.keys()].filter((k) => clips[k]).length;
        if (ready < wanted.size) {
          setNotice(`Giọng đọc xong ${ready}/${wanted.size} câu, ${wanted.size - ready} câu chưa có sẽ im lặng. Bấm “Tải giọng đọc” để thử lại.`);
        } else {
          setNotice(`Đã có giọng đọc cho đủ ${wanted.size} câu. Xem thử sẽ nghe giọng thật, dựng video sẽ ghi giọng vào file.`);
        }
        return clips;
      } catch (e) {
        setNotice(`Chưa tải được giọng đọc: ${e instanceof Error ? e.message : "lỗi không rõ"}. Bấm “Tải giọng đọc” lại.`);
        return voiceClipsRef.current;
      } finally {
        setVoiceBusy(false);
        ensureVoicesRef.current = null;
      }
    })();
    ensureVoicesRef.current = run;
    return run;
  }, [fetchVoiceLines, parsedRaw, voiceLines]);

  const playBeatVoice = useCallback((beat: Beat, p: Parsed) => {
    const text = beatSpeechText(beat, p);
    if (!text) return;
    const gender = beatVoiceGender(beat, p, settingsRef.current.narrator, settingsRef.current.voiceOverrides);
    const clip = voiceClipsRef.current[voiceClipKey(text, gender)];
    if (!clip) return;
    if (!voiceAudioRef.current) voiceAudioRef.current = new Audio();
    const audio = voiceAudioRef.current;
    audio.src = clip.url;
    void audio.play().catch(() => undefined);
  }, []);

  // Vòng vẽ xem thử
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const p = parsedRef.current;
      if (playingRef.current && p.totalSec > 0) {
        timeRef.current += dt;
        if (timeRef.current >= p.totalSec) {
          timeRef.current = 0;
          lastBeatRef.current = -1;
          stopVoiceAudio();
        }
        setTime(timeRef.current);
        const { beat, index } = beatAt(p, timeRef.current);
        if (index !== lastBeatRef.current) {
          lastBeatRef.current = index;
          if (interactedRef.current && settingsRef.current.voice) playBeatVoice(beat, p);
        }
      }
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        drawFrame(ctx, canvas.width, canvas.height, p, timeRef.current, {
          kind: kindRef.current,
          subtitles: settingsRef.current.subtitles,
          brand: settingsRef.current.brand,
          characters: settingsRef.current.characters,
          bubble: settingsRef.current.bubble,
        });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playBeatVoice, stopVoiceAudio]);

  // Nhạc nền xem thử (chỉ sau khi người dùng chạm vào trang);
  // có giọng đọc thì nhạc nhỏ lại để nghe rõ tiếng.
  useEffect(() => {
    if (playing && interacted && settings.music) {
      if (!musicRef.current) musicRef.current = new MusicBox();
      musicRef.current.start(false, kind === "kich_tinh", {
        volume: settings.voice ? 0.05 : 0.16,
      });
    } else {
      musicRef.current?.stop();
    }
    return () => musicRef.current?.stop();
  }, [playing, interacted, settings.music, settings.voice, kind]);

  const togglePlay = () => {
    setInteracted(true);
    const next = !playing;
    setPlaying(next);
    playingRef.current = next;
    if (!next) {
      stopVoiceAudio();
    } else {
      lastBeatRef.current = -1;
      if (settings.voice) void ensureVoices();
    }
  };

  const testVoice = async (gender: VoiceGender) => {
    setInteracted(true);
    const text = gender === "female"
      ? "Xin chào, tôi là Khánh Linh. Tôi sẽ đọc lời kể và vai nữ trong video của bạn."
      : "Xin chào, tôi là Hải Đăng. Tôi sẽ đọc vai nam trong video của bạn.";
    const key = voiceClipKey(text, gender);
    setVoiceBusy(true);
    try {
      const clips = await fetchVoiceLines(new Map([[key, { text, gender }]]));
      const clip = clips[key];
      if (!clip) {
        setNotice(`Chưa nghe thử được giọng ${VOICE_LABEL[gender]}. Bấm lại để thử tiếp.`);
        return;
      }
      if (!voiceAudioRef.current) voiceAudioRef.current = new Audio();
      voiceAudioRef.current.src = clip.url;
      void voiceAudioRef.current.play().catch(() => undefined);
      setNotice(`Đang nghe thử giọng ${VOICE_LABEL[gender]}.`);
    } catch (e) {
      setNotice(`Chưa nghe thử được giọng ${VOICE_LABEL[gender]}: ${e instanceof Error ? e.message : "lỗi không rõ"}.`);
    } finally {
      setVoiceBusy(false);
    }
  };

  const changeKind = (k: Kind) => {
    setKind(k);
    setScript(SAMPLES[k].script);
    setProjectId(null);
    seek(0);
    setNotice(`Đã chuyển sang loại phim ${KIND_LABEL[k]} và nạp kịch bản mẫu.`);
  };

  const copyPrompt = async () => {
    const text = PROMPTS[kind] + (idea.trim() || "<viết ý tưởng của bạn vào đây>");
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Đã chép câu lệnh. Dán vào ChatGPT, Gemini hoặc Claude để lấy kịch bản, rồi dán kết quả vào Bước 2.");
    } catch {
      setNotice("Máy không cho chép tự động. Hãy bấm “Muse viết kịch bản” để viết ngay tại đây.");
    }
  };

  const exportVideo = async () => {
    if (exporting !== null) return;
    lockAllCharacters();
    setInteracted(true);
    stopVoiceAudio();
    // Có giọng đọc thì tải đủ giọng trước, rồi canh lại thời lượng theo giọng thật
    let exp = parsed;
    const voiceBuffers = new Map<string, ArrayBuffer>();
    if (settings.voice) {
      const clips = await ensureVoices();
      const durations = new Map(Object.entries(clips).map(([k, v]) => [k, v.dur]));
      exp = retimeWithVoice(parsedRaw, durations, settings.narrator, settings.voiceOverrides);
      const wanted = voiceLines(parsedRaw, settings);
      const missingCount = [...wanted.keys()].filter((k) => !clips[k]).length;
      if (missingCount > 0) {
        setNotice(`Còn ${missingCount} câu chưa có giọng đọc, các câu đó sẽ im lặng trong file. Đang dựng tiếp…`);
      }
      await Promise.all([...wanted.keys()].map(async (key) => {
        const clip = clips[key];
        if (!clip) return;
        const buf = await fetch(clip.url).then((r) => r.arrayBuffer()).catch(() => null);
        if (buf) voiceBuffers.set(key, buf);
      }));
    }
    const W = orientation === "portrait" ? 720 : 1280;
    const H = orientation === "portrait" ? 1280 : 720;
    if (typeof MediaRecorder === "undefined" || typeof document.createElement("canvas").captureStream !== "function") {
      setNotice("Trình duyệt này chưa hỗ trợ dựng video. Hãy thử Chrome hoặc Safari mới hơn.");
      return;
    }
    const all = [
      { mime: 'video/mp4;codecs="avc1.640028,mp4a.40.2"', ext: "mp4" },
      { mime: "video/mp4", ext: "mp4" },
      { mime: 'video/webm;codecs="vp9,opus"', ext: "webm" },
      { mime: 'video/webm;codecs="vp8,opus"', ext: "webm" },
      { mime: "video/webm", ext: "webm" },
    ].filter((c) => { try { return MediaRecorder.isTypeSupported(c.mime); } catch { return false; } });
    const byExt = new Map<string, { mime: string; ext: string }>();
    for (const c of all) if (!byExt.has(c.ext)) byExt.set(c.ext, c);
    const unique = [...byExt.values()];
    if (unique.length === 0) {
      setNotice("Trình duyệt này chưa hỗ trợ dựng video. Hãy thử Chrome hoặc Safari mới hơn.");
      return;
    }
    exportCancelRef.current = false;
    setExporting(0);
    setNotice(`Đang dựng video ${orientation === "portrait" ? "dọc 720×1280" : "ngang 1280×720"}, dài khoảng ${fmt(exp.totalSec)}${settings.voice ? ", có giọng đọc" : ""}. Giữ trang này mở…`);

    // Một lượt ghi: vẽ bằng setInterval (rAF dừng khi trang bị che), vẽ khung
    // đầu trước khi ghi, và bỏ lượt sớm nếu 2,5 giây chưa có byte nào —
    // một số máy báo hỗ trợ MP4 nhưng ghi ra file rỗng, khi đó thử WebM,
    // cuối cùng thử ghi không tiếng. Giọng đọc và nhạc nền trộn chung một
    // đường tiếng, mỗi câu phát đúng mốc bắt đầu của câu đó.
    const attempt = async (cand: { mime: string; ext: string }, withAudio: boolean) => {
      const canvas = document.createElement("canvas");
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      const previewCtx = canvasRef.current?.getContext("2d") ?? null;
      const stream = canvas.captureStream(30);
      const music = new MusicBox();
      let audioCtx: AudioContext | null = null;
      let master: GainNode | null = null;
      const decodedVoices = new Map<string, AudioBuffer>();
      if (withAudio && (settings.music || (settings.voice && voiceBuffers.size > 0))) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AC) {
          audioCtx = new AC();
          await audioCtx.resume().catch(() => undefined);
          const dest = audioCtx.createMediaStreamDestination();
          master = audioCtx.createGain();
          master.gain.value = 1;
          master.connect(dest);
          // nghe theo trong lúc dựng (nhỏ hơn tiếng ghi vào file)
          const monitor = audioCtx.createGain();
          monitor.gain.value = 0.6;
          master.connect(monitor);
          monitor.connect(audioCtx.destination);
          const track = dest.stream.getAudioTracks()[0];
          if (track) stream.addTrack(track);
          if (settings.voice) {
            await Promise.all([...voiceBuffers.entries()].map(async ([key, raw]) => {
              if (!audioCtx) return;
              const decoded = await audioCtx.decodeAudioData(raw.slice(0)).catch(() => null);
              if (decoded) decodedVoices.set(key, decoded);
            }));
          }
        }
      }
      const cleanupAudio = () => {
        music.stop();
        if (audioCtx) void audioCtx.close().catch(() => undefined);
      };
      return await new Promise<{ blob: Blob; ext: string }>((resolve, reject) => {
        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, { mimeType: cand.mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 128_000 });
        } catch { cleanupAudio(); reject(new Error("recorder")); return; }
        const chunks: Blob[] = [];
        let bytes = 0;
        let settled = false;
        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          window.clearInterval(timer);
          cleanupAudio();
          fn();
        };
        recorder.ondataavailable = (e) => { if (e.data.size > 0) { chunks.push(e.data); bytes += e.data.size; } };
        recorder.onstop = () => finish(() => {
          if (exportCancelRef.current) { reject(new Error("cancelled")); return; }
          const blob = new Blob(chunks, { type: `video/${cand.ext}` });
          if (blob.size < 20_000) reject(new Error("empty"));
          else resolve({ blob, ext: cand.ext });
        });
        recorder.onerror = () => finish(() => reject(new Error("recorder error")));
        const drawAt = (t: number) => {
          drawFrame(ctx, W, H, exp, t, { kind, subtitles: settings.subtitles, brand: settings.brand, characters: settings.characters, bubble: settings.bubble });
          if (previewCtx && canvasRef.current) {
            drawFrame(previewCtx, canvasRef.current.width, canvasRef.current.height, exp, t, {
              kind, subtitles: settings.subtitles, brand: settings.brand, characters: settings.characters, bubble: settings.bubble,
            });
          }
        };
        drawAt(0);
        const started = performance.now();
        try { recorder.start(250); } catch { finish(() => reject(new Error("start"))); return; }
        // Tiếng bắt đầu cùng mốc với hình: nhạc chạy ngay, từng câu giọng
        // Giọng đọc hẹn giờ đúng giây bắt đầu của câu trong kịch bản.
        if (audioCtx && master) {
          if (settings.music) {
            music.start(false, kind === "kich_tinh", {
              ctx: audioCtx, output: master,
              volume: settings.voice ? 0.05 : 0.16,
            });
          }
          if (settings.voice) {
            const startAt = audioCtx.currentTime + 0.03;
            exp.beats.forEach((beat, i) => {
              const text = beatSpeechText(beat, exp);
              if (!text || !audioCtx || !master) return;
              const gender = beatVoiceGender(beat, exp, settings.narrator, settings.voiceOverrides);
              const decoded = decodedVoices.get(voiceClipKey(text, gender));
              if (!decoded) return;
              const src = audioCtx.createBufferSource();
              src.buffer = decoded;
              src.connect(master);
              src.start(startAt + beatStart(exp, i));
            });
          }
        }
        const timer = window.setInterval(() => {
          if (settled) return;
          const elapsed = (performance.now() - started) / 1000;
          if (exportCancelRef.current) {
            try { recorder.stop(); } catch { finish(() => reject(new Error("cancelled"))); }
            return;
          }
          if (recorder.state === "inactive") {
            finish(() => reject(new Error("stopped early")));
            return;
          }
          if (elapsed > 2.5 && bytes === 0) {
            finish(() => reject(new Error("no data")));
            try { recorder.stop(); } catch { /* đã chốt */ }
            return;
          }
          if (elapsed >= exp.totalSec) {
            drawAt(exp.totalSec - 0.001);
            setExporting(100);
            window.clearInterval(timer);
            try { recorder.stop(); } catch { finish(() => reject(new Error("stop"))); }
            return;
          }
          drawAt(elapsed);
          setExporting(Math.min(99, Math.round((elapsed / exp.totalSec) * 100)));
        }, 1000 / 30);
      });
    };

    const attempts = [
      ...unique.map((c) => ({ cand: c, withAudio: true })),
      ...unique.map((c) => ({ cand: c, withAudio: false })),
    ];
    let result: { blob: Blob; ext: string } | null = null;
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      if (!a || exportCancelRef.current) break;
      if (i > 0) setNotice(`Định dạng trước không ghi được trên máy này, đang thử ${a.cand.ext.toUpperCase()}${a.withAudio ? "" : " không tiếng"}…`);
      try {
        result = await attempt(a.cand, a.withAudio);
        break;
      } catch (e) {
        if (e instanceof Error && e.message === "cancelled") break;
      }
    }
    setExporting(null);
    if (exportCancelRef.current) { setNotice("Đã hủy dựng video."); return; }
    if (!result) {
      setNotice("Dựng video không thành công trên máy này. Bấm dựng lại và giữ trang mở, không khóa màn hình; nếu vẫn lỗi, thử Chrome hoặc Safari mới hơn.");
      return;
    }
    const fixed = await fixRecordedDuration(result.blob, result.ext, exp.totalSec);
    const name = `${slugName(exp.title)}.${result.ext}`;
    download(fixed, name);
    if (lastExport) URL.revokeObjectURL(lastExport.url);
    setLastExport({ url: URL.createObjectURL(fixed), name, sizeMb: (fixed.size / 1024 / 1024).toFixed(1) });
    record.mutate({ format: result.ext, durationSec: exp.totalSec });
    setNotice(`Dựng xong ${name} (${(fixed.size / 1024 / 1024).toFixed(1)} MB, ${fmt(exp.totalSec)}). Phụ đề đã gắn vào hình${settings.voice ? ", có giọng đọc" : ""}${settings.music ? ", có nhạc nền" : ""}. Tải thêm file .srt ở dưới nếu đăng YouTube.`);
  };

  const exportCover = () => {
    lockAllCharacters();
    const W = orientation === "portrait" ? 1080 : 1920;
    const H = orientation === "portrait" ? 1920 : 1080;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawFrame(ctx, W, H, parsed, 1.2, { kind, subtitles: false, brand: settings.brand, characters: settings.characters, bubble: settings.bubble });
    canvas.toBlob((blob) => {
      if (blob) { download(blob, `${slugName(parsed.title)}-bia.png`); setNotice("Đã tải ảnh bìa PNG."); }
    }, "image/png");
  };

  const exportSrt = () => {
    download(new Blob([buildSrt(parsed)], { type: "text/plain;charset=utf-8" }), `${slugName(parsed.title)}.srt`);
    setNotice("Đã tải file phụ đề .srt khớp mốc thời gian từng câu.");
  };

  const openProject = (id: number) => {
    const p = projects.data?.projects.find((x) => x.id === id);
    if (!p) return;
    setKind(p.kind);
    setOrientation(p.orientation);
    setScript(p.script);
    setProjectId(p.id);
    try {
      const s = JSON.parse(p.settings) as Partial<Settings>;
      setSettings({
        voice: s.voice ?? true, music: s.music ?? true, subtitles: s.subtitles ?? true,
        brand: s.brand ?? "", bubble: s.bubble ?? true, narrator: s.narrator ?? "female",
        voiceOverrides: s.voiceOverrides ?? {},
        characters: s.characters ?? {},
      });
    } catch { /* giữ cài đặt hiện tại */ }
    seek(0);
    setNotice(`Đã mở dự án “${p.title}”.`);
  };

  const lookOf = (name: string, desc: string): CharacterLook =>
    settings.characters[name] ?? defaultLook(name, desc, 0, kind);
  const setLook = (name: string, desc: string, patch: Partial<CharacterLook>) => {
    setSettings((s) => ({
      ...s,
      characters: { ...s.characters, [name]: { ...(s.characters[name] ?? lookOf(name, desc)), ...patch } },
    }));
  };
  const lockedCount = parsedRaw.roles.filter((r) => lookOf(r.name, r.desc).locked).length;
  // Dựng/xuất bìa = chốt diện mạo hiện tại của mọi vai trước khi render,
  // để nhân vật không đổi giữa chừng; muốn chỉnh lại thì mở khóa trong thẻ.
  const lockAllCharacters = () => {
    if (kind === "ve_tay" || parsedRaw.roles.length === 0) return;
    setSettings((s) => {
      const characters = { ...s.characters };
      for (const r of parsedRaw.roles) {
        characters[r.name] = { ...(characters[r.name] ?? lookOf(r.name, r.desc)), locked: true };
      }
      return { ...s, characters };
    });
  };

  const wantedVoices = voiceLines(parsedRaw, settings);
  const readyVoices = [...wantedVoices.keys()].filter((k) => voiceClips[k]).length;
  const currentBeat = beatAt(parsed, Math.min(time, Math.max(0, parsed.totalSec - 0.001))).index;
  const stageW = orientation === "portrait" ? 720 : 1280;
  const stageH = orientation === "portrait" ? 1280 : 720;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-4">
        <p className="text-sm text-[var(--dim)]">
          Dán kịch bản chữ, ra video hoàn chỉnh: nhân vật diễn, giọng đọc, phụ đề, nhạc nền và ảnh bìa —
          theo luồng repo{" "}
          <a className="font-semibold text-[var(--accent)] underline" href="https://github.com/geminipro0911-web/video" target="_blank" rel="noreferrer">
            geminipro0911-web/video
          </a>
          , dựng ngay trên máy này.
        </p>

        {/* Loại phim + khổ */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" role="tablist" aria-label="Loại phim">
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
            <button
              key={k} type="button" role="tab" aria-selected={kind === k}
              onClick={() => changeKind(k)}
              className={`rounded-2xl border px-3 py-3 text-left transition ${kind === k ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] bg-[var(--surface)]"}`}
            >
              <span className="block text-base font-extrabold">{KIND_LABEL[k]}</span>
              <span className={`block text-xs ${kind === k ? "text-white/85" : "text-[var(--dim)]"}`}>{KIND_DESC[k]}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Khổ video:</span>
          <button type="button" aria-pressed={orientation === "portrait"} onClick={() => setOrientation("portrait")}
            className={`rounded-full px-4 py-2 text-sm font-bold ${orientation === "portrait" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)]"}`}>
            Dọc 9:16
          </button>
          <button type="button" aria-pressed={orientation === "landscape"} onClick={() => setOrientation("landscape")}
            className={`rounded-full px-4 py-2 text-sm font-bold ${orientation === "landscape" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)]"}`}>
            Ngang 16:9
          </button>
          <span className="text-sm text-[var(--dim)]">
            {parsed.sceneCount} cảnh · {parsed.beats.length} câu · khoảng {fmt(parsed.totalSec)}
          </span>
        </div>

        {notice && (
          <p role="status" className="mt-3 rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm font-medium">{notice}</p>
        )}

        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_400px]">
          {/* Cột trái: 3 bước (trên điện thoại sân khấu xem thử lên trước) */}
          <div className="order-2 min-w-0 space-y-6 lg:order-1">
            <section aria-labelledby="buoc1" className="rounded-3xl bg-[var(--surface)] p-4 sm:p-5">
              <h2 id="buoc1" className="text-lg font-extrabold"><span className="text-[var(--accent)]">Bước 1.</span> Lấy kịch bản</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Viết ý tưởng ngắn, Muse viết kịch bản đúng dạng máy đọc được. Hoặc chép câu lệnh sang ChatGPT/Gemini/Claude.
              </p>
              <label htmlFor="idea" className="mt-3 block text-sm font-semibold">Ý tưởng của bạn</label>
              <textarea
                id="idea" {...FIELDS.writeScript.idea} value={idea} onChange={(e) => setIdea(e.target.value)}
                rows={3} placeholder="Ví dụ: Cô gái quê lên thành phố làm thêm, bị mất ví, được bà cụ bán xôi giúp…"
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={write.isPending || idea.trim().length < 3}
                  onClick={() => write.mutate()}
                  className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-bold text-white disabled:opacity-50">
                  {write.isPending ? "Muse đang viết…" : "Muse viết kịch bản"}
                </button>
                <button type="button" onClick={copyPrompt}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-5 py-2.5 font-bold">
                  Chép câu lệnh
                </button>
                <button type="button" onClick={() => { setScript(SAMPLES[kind].script); setProjectId(null); seek(0); }}
                  className="rounded-full border border-[var(--border)] px-5 py-2.5 font-bold">
                  {SAMPLES[kind].label}
                </button>
              </div>
            </section>

            <section aria-labelledby="buoc2" className="rounded-3xl bg-[var(--surface)] p-4 sm:p-5">
              <h2 id="buoc2" className="text-lg font-extrabold"><span className="text-[var(--accent)]">Bước 2.</span> Dán / sửa kịch bản</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {kind === "ve_tay"
                  ? "Mỗi ô cách nhau một dòng trống: dòng đầu là chữ viết lên bảng (chữ to | chữ nhỏ), các dòng sau là lời đọc."
                  : kind === "ke_2d"
                    ? "TẬP: số tập · CẢNH: nơi chốn | vai · BIỂN: chữ biển hiệu lớn · KỂ: lời kể · Tên (nét mặt, cử chỉ): lời thoại. Nét mặt: ngơ ngác, ngạc nhiên, tức giận, lo lắng…"
                    : "CẢNH: nơi chốn | vai · KỂ: lời kể · Tên (nét mặt): lời thoại · [Tên: cử chỉ]. Truyện viết thường cũng được, máy tự chọn cảnh."}
              </p>
              <label htmlFor="script" className="sr-only">Kịch bản</label>
              <textarea
                id="script" {...FIELDS.saveProject.script} value={script}
                onChange={(e) => setScript(e.target.value)} rows={16} spellCheck={false}
                className="mt-3 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm leading-6"
              />
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-[var(--dim)]">
                <span>{script.length.toLocaleString("vi-VN")} ký tự</span>
                <span>Tiêu đề: <strong className="text-[var(--text)]">{parsed.title}</strong></span>
                {parsed.roles.length > 0 && <span>Vai: {parsed.roles.map((r) => r.name).join(", ")}</span>}
              </div>
              {parsed.warnings.length > 0 && (
                <ul className="mt-3 space-y-1 rounded-xl bg-amber-500/15 px-4 py-3 text-sm">
                  {parsed.warnings.map((w) => <li key={w}>⚠ {w}</li>)}
                </ul>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={save.isPending} onClick={() => save.mutate()}
                  className="rounded-full bg-[var(--text)] px-5 py-2.5 font-bold text-[var(--bg)] disabled:opacity-50">
                  {save.isPending ? "Đang lưu…" : projectId ? "Lưu thay đổi" : "Lưu dự án"}
                </button>
                <button type="button" onClick={() => { setProjectId(null); setScript(""); seek(0); }}
                  className="rounded-full border border-[var(--border)] px-5 py-2.5 font-bold">
                  Dự án mới trống
                </button>
              </div>

              {kind !== "ve_tay" && parsedRaw.roles.length > 0 && (
                <div className="mt-6">
                  <h3 className="text-base font-extrabold">
                    Thẻ nhân vật <span className="text-sm font-semibold text-[var(--dim)]">
                      — đã chốt {lockedCount}/{parsedRaw.roles.length} vai
                    </span>
                  </h3>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    Máy tự tạo nhân vật từ dòng VAI. Xem trước biểu cảm/cử chỉ, đổi tóc,
                    trang phục, màu sắc hoặc bấm “Tạo lại”, rồi chốt để giữ nguyên diện mạo
                    xuyên suốt mọi cảnh và khi xuất video. Nhân vật lưu theo dự án khi bấm “Lưu dự án”.
                  </p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    {parsedRaw.roles.map((role) => {
                      const look = lookOf(role.name, role.desc);
                      const locked = Boolean(look.locked);
                      const hairs = look.gender === "female" ? HAIR_STYLES_F : HAIR_STYLES_M;
                      return (
                        <article key={role.name} className="rounded-2xl bg-[var(--surface2)] p-3">
                          <CharPreview name={role.name} desc={role.desc} look={look} kind={kind} />
                          <p className="mt-2 font-extrabold">
                            {role.name}
                            {role.desc && <span className="font-medium text-[var(--dim)]"> · {role.desc}</span>}
                            {locked && <span className="ml-2 rounded-full bg-[var(--teal)] px-2 py-0.5 text-xs font-bold text-white">Đã chốt</span>}
                          </p>
                          <div className="mt-2 flex gap-2">
                            {(["female", "male"] as VoiceGender[]).map((g) => (
                              <button key={g} type="button" disabled={locked} aria-pressed={look.gender === g}
                                aria-label={`Giới tính ${g === "female" ? "nữ" : "nam"} cho vai ${role.name}`}
                                onClick={() => {
                                  setLook(role.name, role.desc, {
                                    gender: g,
                                    hair: g === "female" ? "long" : "neat",
                                    outfit: look.outfit === "dress" && g === "male" ? "casual" : look.outfit,
                                  });
                                  setSettings((s) => ({
                                    ...s,
                                    voiceOverrides: { ...s.voiceOverrides, [role.name]: g },
                                  }));
                                }}
                                className={`rounded-full px-3 py-1.5 text-sm font-bold disabled:opacity-40 ${look.gender === g ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)] border border-[var(--border)]"}`}>
                                {g === "female" ? "Nữ" : "Nam"}
                              </button>
                            ))}
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <label className="text-xs font-semibold text-[var(--dim)]">
                              Kiểu tóc
                              <select disabled={locked} value={look.hair}
                                aria-label={`Kiểu tóc của ${role.name}`}
                                onChange={(e) => setLook(role.name, role.desc, { hair: e.target.value as HairStyle })}
                                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-40">
                                {hairs.map((h) => <option key={h} value={h}>{HAIR_LABELS[h]}</option>)}
                              </select>
                            </label>
                            {kind !== "ke_2d" && (
                            <label className="text-xs font-semibold text-[var(--dim)]">
                              Trang phục
                              <select disabled={locked} value={look.outfit}
                                aria-label={`Trang phục của ${role.name}`}
                                onChange={(e) => setLook(role.name, role.desc, { outfit: e.target.value as Outfit })}
                                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-40">
                                {(Object.keys(OUTFIT_LABELS) as Outfit[])
                                  .filter((o) => o !== "dress" || look.gender === "female")
                                  .map((o) => <option key={o} value={o}>{OUTFIT_LABELS[o]}</option>)}
                              </select>
                            </label>
                            )}
                          </div>
                          <div className="mt-3 space-y-2">
                            <Swatches label="Màu tóc" colors={HAIR_COLORS} value={look.hairColor} disabled={locked}
                              onPick={(i) => setLook(role.name, role.desc, { hairColor: i })} />
                            {kind === "ke_2d" ? (
                              <>
                                <Swatches label="Màu áo" colors={SHIRT_COLORS_2D} value={look.outfitColor} disabled={locked}
                                  onPick={(i) => setLook(role.name, role.desc, { outfitColor: i })} />
                                <Swatches label="Màu quần" colors={PANTS_COLORS} value={look.pantsColor ?? 0} disabled={locked}
                                  onPick={(i) => setLook(role.name, role.desc, { pantsColor: i })} />
                              </>
                            ) : (
                              <>
                                <Swatches label="Màu trang phục" colors={OUTFIT_COLORS} value={look.outfitColor} disabled={locked}
                                  onPick={(i) => setLook(role.name, role.desc, { outfitColor: i })} />
                                <Swatches label="Màu mắt" colors={EYE_COLORS} value={look.eyeColor} disabled={locked}
                                  onPick={(i) => setLook(role.name, role.desc, { eyeColor: i })} />
                              </>
                            )}
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" disabled={locked}
                              onClick={() => setLook(role.name, role.desc, variantLook(look, role.name, role.desc, kind))}
                              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold disabled:opacity-40">
                              ↻ Tạo lại
                            </button>
                            <button type="button"
                              onClick={() => {
                                setLook(role.name, role.desc, { locked: !locked });
                                setNotice(locked
                                  ? `Đã mở khóa nhân vật ${role.name} để chỉnh tiếp.`
                                  : `Đã chốt nhân vật ${role.name}. Diện mạo này giữ nguyên ở mọi cảnh; bấm “Lưu dự án” để lưu theo dự án.`);
                              }}
                              className={`rounded-full px-4 py-2 text-sm font-bold text-white ${locked ? "bg-[var(--dim)]" : "bg-[var(--teal)]"}`}>
                              {locked ? "Mở khóa chỉnh" : "✓ Chốt nhân vật này"}
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  {lockedCount < parsedRaw.roles.length && (
                    <button type="button"
                      onClick={() => {
                        setSettings((s) => {
                          const characters = { ...s.characters };
                          for (const r of parsedRaw.roles) {
                            characters[r.name] = { ...(characters[r.name] ?? lookOf(r.name, r.desc)), locked: true };
                          }
                          return { ...s, characters };
                        });
                        setNotice("Đã chốt tất cả nhân vật. Sang Bước 3 xem thử rồi dựng video.");
                      }}
                      className="mt-3 rounded-full bg-[var(--teal)] px-5 py-2.5 font-bold text-white">
                      ✓ Chốt tất cả nhân vật
                    </button>
                  )}
                </div>
              )}

              <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Storyboard — bấm để nhảy tới câu</h3>
              <ol className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {parsed.beats.map((b, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => { setInteracted(true); seek(beatStart(parsed, i)); setPlaying(true); playingRef.current = true; }}
                      className={`w-full rounded-xl px-3 py-2 text-left text-sm ${i === currentBeat ? "bg-[var(--accent)] text-white" : "bg-[var(--surface2)]"}`}>
                      <span className="font-bold">{fmt(beatStart(parsed, i))}</span>{" "}
                      <span className="opacity-80">{b.type === "title" ? "Mở đầu" : b.type === "end" ? "Kết" : b.type === "board" ? "Bảng số liệu" : `${b.scene.place}${b.speaker ? ` · ${b.speaker}` : " · Kể"}`}</span>
                      <span className="block truncate font-medium">{b.type === "title" ? parsed.title : b.text}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>

            <section aria-labelledby="duphong" className="rounded-3xl bg-[var(--surface)] p-4 sm:p-5">
              <h2 id="duphong" className="text-lg font-extrabold">Dự án đã lưu</h2>
              {projects.isPending && <p className="mt-2 text-sm text-[var(--dim)]">Đang tải…</p>}
              {projects.data && projects.data.projects.length === 0 && (
                <p className="mt-2 text-sm text-[var(--dim)]">Chưa có dự án nào. Viết kịch bản rồi bấm “Lưu dự án”.</p>
              )}
              <ul className="mt-3 space-y-2">
                {projects.data?.projects.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2">
                    <button type="button" onClick={() => openProject(p.id)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate font-bold">{p.title}</span>
                      <span className="block text-xs text-[var(--dim)]">
                        {KIND_LABEL[p.kind]} · {p.orientation === "portrait" ? "dọc" : "ngang"} · sửa {new Date(p.updatedAt).toLocaleString("vi-VN")}
                      </span>
                    </button>
                    <button type="button" aria-label={`Xóa dự án ${p.title}`} onClick={() => remove.mutate(p.id)}
                      className="rounded-full px-3 py-2 text-sm font-bold text-red-500">Xóa</button>
                  </li>
                ))}
              </ul>
              {projects.data && projects.data.renders.length > 0 && (
                <>
                  <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Lần dựng gần đây</h3>
                  <ul className="mt-2 space-y-1 text-sm text-[var(--dim)]">
                    {projects.data.renders.slice(0, 6).map((r) => (
                      <li key={r.id}>
                        {r.title} · {r.format.toUpperCase()} · {fmt(r.durationSec)} · {new Date(r.createdAt).toLocaleString("vi-VN")}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>

          {/* Cột phải: sân khấu + dựng */}
          <div className="order-1 min-w-0 lg:order-2">
            <div className="lg:sticky lg:top-4 space-y-4">
              <section aria-labelledby="buoc3" className="rounded-3xl bg-[var(--surface)] p-4">
                <h2 id="buoc3" className="text-lg font-extrabold"><span className="text-[var(--accent)]">Bước 3.</span> Xem thử rồi dựng</h2>
                {kind !== "ve_tay" && parsedRaw.roles.length > 0 && lockedCount < parsedRaw.roles.length && (
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    Nhân vật đã chốt {lockedCount}/{parsedRaw.roles.length} vai. Bấm dựng sẽ tự chốt
                    diện mạo hiện tại của các vai còn lại trước khi render.
                  </p>
                )}
                <div className={`mx-auto mt-3 overflow-hidden rounded-2xl bg-black ${orientation === "portrait" ? "max-w-[340px]" : "max-w-full"}`}>
                  <canvas ref={canvasRef} width={stageW} height={stageH} className="block h-auto w-full"
                    aria-label={`Xem thử phim ${parsed.title}`} />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button type="button" onClick={togglePlay} aria-label={playing ? "Tạm dừng xem thử" : "Phát xem thử"}
                    className="rounded-full bg-[var(--accent)] px-5 py-2.5 font-bold text-white">
                    {playing ? "❚❚ Dừng" : "▶ Xem thử"}
                  </button>
                  <button type="button" onClick={() => { setInteracted(true); seek(0); setPlaying(true); playingRef.current = true; }}
                    className="rounded-full border border-[var(--border)] px-4 py-2.5 font-bold">Từ đầu</button>
                  <span className="text-sm tabular-nums text-[var(--dim)]">{fmt(time)} / {fmt(parsed.totalSec)}</span>
                </div>
                <label htmlFor="seek" className="sr-only">Tua xem thử</label>
                <input id="seek" type="range" min={0} max={Math.max(0.1, parsed.totalSec)} step={0.05} value={Math.min(time, parsed.totalSec)}
                  onChange={(e) => seek(Number(e.target.value))} className="mt-2 w-full accent-[#ff6b4a]" />

                <div className="mt-3 grid grid-cols-3 gap-2 text-sm font-semibold">
                  {([
                    ["voice", "Giọng đọc"],
                    ["music", "Nhạc nền"],
                    ["subtitles", "Phụ đề"],
                  ] as ["voice" | "music" | "subtitles", string][]).map(([key, label]) => (
                    <label key={key} className="flex cursor-pointer items-center gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
                      <input type="checkbox" checked={Boolean(settings[key])}
                        onChange={(e) => setSettings((s) => ({ ...s, [key]: e.target.checked }))}
                        className="h-5 w-5 accent-[#ff6b4a]" />
                      {label}
                    </label>
                  ))}
                </div>
                {kind === "ke_2d" && (
                  <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-sm font-semibold">
                    <input type="checkbox" checked={settings.bubble}
                      onChange={(e) => setSettings((s) => ({ ...s, bubble: e.target.checked }))}
                      className="h-5 w-5 accent-[#ff6b4a]" />
                    Bong bóng thoại trên đầu người nói
                  </label>
                )}
                <label htmlFor="brand" className="mt-3 block text-sm font-semibold">Tên kênh gắn góc video (không bắt buộc)</label>
                <input id="brand" value={settings.brand} maxLength={40}
                  onChange={(e) => setSettings((s) => ({ ...s, brand: e.target.value }))}
                  placeholder="Ví dụ: Kênh của tôi"
                  className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base" />
                {settings.voice && (
                  <div className="mt-3 rounded-2xl bg-[var(--surface2)] p-3">
                    <p className="text-sm font-extrabold">Giọng đọc</p>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      Nam: Hải Đăng — CIT Voice Studio chạy offline trên máy Muse · Nữ: Khánh Linh
                      (Avibi vi_north_female_khanh_linh_callbot). Giọng ghi thẳng vào file video.
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">Giọng kể:</span>
                      {(["female", "male"] as VoiceGender[]).map((g) => (
                        <button key={g} type="button" aria-pressed={settings.narrator === g}
                          onClick={() => setSettings((s) => ({ ...s, narrator: g }))}
                          className={`rounded-full px-3 py-1.5 font-bold ${settings.narrator === g ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)] border border-[var(--border)]"}`}>
                          {VOICE_LABEL[g]}
                        </button>
                      ))}
                    </div>
                    {parsedRaw.roles.length > 0 && (
                      <div className="mt-2 space-y-1.5 text-sm">
                        <p className="font-semibold">Giọng từng vai:</p>
                        {parsedRaw.roles.map((role) => {
                          const g = settings.voiceOverrides[role.name] ?? roleGender(role.name, role.desc);
                          return (
                            <div key={role.name} className="flex flex-wrap items-center gap-2">
                              <span className="min-w-20 font-medium">{role.name}</span>
                              {(["female", "male"] as VoiceGender[]).map((vg) => (
                                <button key={vg} type="button"
                                  aria-label={`Giọng ${VOICE_LABEL[vg]} cho vai ${role.name}`}
                                  aria-pressed={g === vg}
                                  onClick={() => setSettings((s) => ({
                                    ...s,
                                    voiceOverrides: { ...s.voiceOverrides, [role.name]: vg },
                                  }))}
                                  className={`rounded-full px-3 py-1 text-xs font-bold ${g === vg ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] border border-[var(--border)]"}`}>
                                  {vg === "female" ? "Nữ Khánh Linh" : "Nam Hải Đăng"}
                                </button>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" disabled={voiceBusy || wantedVoices.size === 0}
                        onClick={() => { setInteracted(true); void ensureVoices(); }}
                        className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                        {voiceBusy ? "Đang tải giọng…" : `Tải giọng đọc (${readyVoices}/${wantedVoices.size} câu)`}
                      </button>
                      <button type="button" disabled={voiceBusy} onClick={() => void testVoice("female")}
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold disabled:opacity-50">
                        Nghe thử nữ
                      </button>
                      <button type="button" disabled={voiceBusy} onClick={() => void testVoice("male")}
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-bold disabled:opacity-50">
                        Nghe thử nam
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-[var(--dim)]">
                      Câu đã tải được giữ lại, sửa kịch bản chỉ tải câu mới. Bấm “Xem thử”
                      hoặc “Dựng video” máy cũng tự tải giọng còn thiếu.
                    </p>
                  </div>
                )}

                {exporting !== null ? (
                  <div className="mt-4">
                    <div className="h-3 overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar" aria-valuenow={exporting} aria-valuemin={0} aria-valuemax={100} aria-label="Tiến độ dựng video">
                      <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${exporting}%` }} />
                    </div>
                    <p className="mt-2 text-sm font-semibold">Đang dựng… {exporting}%</p>
                    <button type="button" onClick={() => { exportCancelRef.current = true; }}
                      className="mt-2 rounded-full border border-[var(--border)] px-4 py-2 font-bold">Hủy dựng</button>
                  </div>
                ) : (
                  <button type="button" onClick={exportVideo} disabled={parsed.beats.length === 0}
                    className="mt-4 w-full rounded-full bg-[var(--accent)] px-5 py-3.5 text-lg font-extrabold text-white disabled:opacity-50">
                    🎬 Dựng video & tải về
                  </button>
                )}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" onClick={exportCover} className="rounded-full border border-[var(--border)] px-4 py-2.5 font-bold">Tải ảnh bìa</button>
                  <button type="button" onClick={exportSrt} className="rounded-full border border-[var(--border)] px-4 py-2.5 font-bold">Tải phụ đề .srt</button>
                </div>

                {lastExport && (
                  <div className="mt-4">
                    <p className="text-sm font-bold">Video vừa dựng: {lastExport.name} ({lastExport.sizeMb} MB)</p>
                    <video src={lastExport.url} controls playsInline className={`mt-2 w-full rounded-2xl bg-black ${orientation === "portrait" ? "mx-auto max-w-[300px]" : ""}`} />
                    <a href={lastExport.url} download={lastExport.name}
                      className="mt-2 inline-block rounded-full bg-[var(--text)] px-4 py-2 font-bold text-[var(--bg)]">
                      Tải lại file này
                    </a>
                  </div>
                )}
              </section>

              <section className="rounded-3xl bg-[var(--surface)] p-4 text-sm">
                <h2 className="font-extrabold">Cách máy dựng ở đây khác bản gốc thế nào?</h2>
                <p className="mt-1 text-[var(--dim)]">
                  Bản gốc trong repo dùng Cloudflare + GitHub Actions + giọng VieNeu-TTS để dựng MP4,
                  mất 3–8 phút mỗi phim. Bản trong Muse này giữ nguyên luồng 3 bước và định dạng
                  kịch bản, vẽ và dựng ngay trên máy bạn, còn giọng đọc gồm nữ Khánh Linh qua provider Avibi và nam Hải Đăng của
                  CIT Voice Studio chạy offline, ghi thẳng vào file,
                  kèm nhạc nền, phụ đề cháy sẵn và file .srt riêng.
                </p>
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
