import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const kindSchema = z.enum(["anime", "kich_tinh", "ke_chuyen", "ke_2d", "ve_tay"]);
const orientationSchema = z.enum(["portrait", "landscape"]);

const projectShape = z.object({
  id: z.number(),
  title: z.string(),
  kind: kindSchema,
  orientation: orientationSchema,
  script: z.string(),
  settings: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const FORMAT_GUIDE: Record<string, string> = {
  anime: `Định dạng kịch bản phim hoạt hình (mỗi dòng một lệnh):
TÊN: <tên phim>
NHẠC: nhẹ
VAI: Tên1 = mô tả ngắn; Tên2 = mô tả ngắn
CẢNH: <nơi chốn>, sáng|chiều|đêm | Tên1, Tên2
[Tên1: cử chỉ, nét mặt]
KỂ: <lời kể của người kể chuyện>
Tên1 (nét mặt): <lời thoại ngắn>
BẢNG: <tiêu đề bảng> | ghi chú: <ghi chú>
+ <khoản> = <số>
KẾT: <chữ to> | <chữ nhỏ>
Nơi chốn chỉ dùng các nơi máy vẽ được: phòng trọ, bếp nhà quê, sân nhà quê, cổng làng, đường làng, chợ quê, bến sông, rừng, sân bay, chuyến tàu đêm, xưởng, ký túc xá, quán cà phê, văn phòng, trường học, thành phố đêm, biển, nhà tranh, phòng khách, bệnh viện, công viên, cảng, phòng tin tức, đường phố.
Cử chỉ/nét mặt chỉ dùng: cười, buồn, khóc, ngạc nhiên, lo, mệt, thở dài, vẫy tay, gọi điện, ôm, đi, chạy, ăn, làm việc, lau mồ hôi, che miệng, gật đầu, lắc đầu, chống nạnh, nhảy mừng, quỳ, ôm đầu, đưa tay, chỉ tay, khoanh tay, ấm áp, hiền, nghiêm túc, lo lắng.
Viết 4-7 cảnh, mỗi câu thoại/kể dưới 18 từ, tổng khoảng 45-75 giây đọc. Có mở đầu cuốn hút và KẾT đọng lại.`,
  kich_tinh: `Định dạng kịch bản phim kịch tính nhiều tập (mỗi dòng một lệnh):
TÊN: <tên phim>
NHẠC: kịch tính
VAI: Tên1 = mô tả ngắn; Tên2 = mô tả ngắn
CẢNH: <nơi chốn>, đêm | Tên1, Tên2
KỂ: <lời kể gay cấn>
Tên1 (nét mặt): <lời thoại ngắn, sắc>
KẾT: <câu chốt gây tò mò tập sau> | <chữ nhỏ>
Nơi chốn chỉ dùng: văn phòng, phòng khách, thành phố đêm, quán cà phê, bệnh viện, sân bay, cổng làng, phòng trọ, công viên, biển, cảng, phòng tin tức, đường phố.
Cử chỉ/nét mặt chỉ dùng: cười, buồn, khóc, ngạc nhiên, lo, mệt, thở dài, vẫy tay, gọi điện, ôm, đi, chạy, chống nạnh, gật đầu, lắc đầu, che miệng.
Viết 4-6 cảnh, thoại ngắn dồn dập, có một cú twist ở cuối, KẾT bỏ lửng.`,
  ke_chuyen: `Định dạng kịch bản kể chuyện người que (mỗi dòng một lệnh):
TÊN: <tên phim>
NHẠC: nhẹ
VAI: Tên1 = mô tả ngắn; Tên2 = mô tả ngắn
CẢNH: <nơi chốn>, sáng|chiều|đêm | Tên1, Tên2
[Tên1: cử chỉ, nét mặt]
KỂ: <lời kể>
Tên1 (nét mặt): <lời thoại ngắn>
KẾT: <chữ to> | <chữ nhỏ>
Nơi chốn chỉ dùng: phòng trọ, bếp nhà quê, sân nhà quê, cổng làng, đường làng, chợ quê, bến sông, rừng, sân bay, quán cà phê, văn phòng, trường học, thành phố đêm, biển, công viên, chợ quê.
Cử chỉ/nét mặt chỉ dùng: cười, buồn, khóc, ngạc nhiên, lo, mệt, thở dài, vẫy tay, gọi điện, ôm, đi, chạy, ăn, làm việc, lau mồ hôi, che miệng, gật đầu, lắc đầu, nhảy mừng.
Công thức: 30% hài, 30% kiến thức/thông tin thật, 40% tình người. Viết 4-7 cảnh, mỗi câu dưới 18 từ.`,
  ke_2d: `Định dạng kịch bản kể chuyện 2D (nhân vật đầu to mắt tròn, bong bóng thoại, mỗi dòng một lệnh):
TÊN: <tiêu đề tập kiểu giật tít nhưng đúng nội dung>
TẬP: 1
NHẠC: nhẹ
VAI: Tên1 = mô tả ngắn; Tên2 = mô tả ngắn; Tên3 = mô tả ngắn
CẢNH: <nơi chốn>, sáng|chiều|đêm | Tên1, Tên2, Tên3
BIỂN: <chữ biển hiệu lớn của cảnh, ví dụ KHU CÔNG NGHIỆP AN PHÚ>
KỂ: <lời kể ngắn>
Tên1 (nét mặt, cử chỉ): <thoại ngắn dưới 14 từ>
KẾT: <chữ to> | <chữ nhỏ>
Nơi chốn chỉ dùng: cổng khu công nghiệp, xưởng, phòng trọ, quán cơm, quán cà phê, đường phố, chợ quê, sân nhà quê, văn phòng, lớp học, trường học, công viên, bến sông.
Nét mặt/cử chỉ chỉ dùng: ngơ ngác, ngạc nhiên, tức giận, cười, buồn, khóc, lo lắng, hốt hoảng, chỉ tay, kéo tay, khoanh tay, vẫy tay, che miệng, chống nạnh, nhảy mừng, ôm đầu.
Viết 3-5 cảnh, thoại hài, có một cú twist nhỏ, kết ấm áp, tổng khoảng 45-75 giây đọc.`,
  ve_tay: `Định dạng kịch bản vẽ tay trên bảng (mỗi Ô cách nhau một dòng trống):
TIÊU ĐỀ: <tiêu đề video>
NGUỒN: <nguồn thông tin nếu có>

<chữ to tối đa 18 ký tự> | <chữ nhỏ>
<câu lời đọc thứ nhất>
<câu lời đọc thứ hai>

1. <ý một> | <chữ nhỏ>
<câu lời đọc>

2. <ý hai> | <chữ nhỏ>
<câu lời đọc>

Bạn nghĩ sao? | Bình luận nhé!
<câu kêu gọi cuối>
Viết 5-7 ô, lời đọc ngắn rõ, chỉ dùng thông tin chắc chắn, không bịa số liệu; nếu ý tưởng thiếu số liệu thì viết định tính.`,
};

// Bộ nhớ đệm giọng đọc: khóa blob theo giọng + nội dung câu, câu giống
// nhau không bao giờ tổng hợp lại. Nữ Khánh Linh qua Avibi (khóa cũ
// tts/female-… giữ nguyên để dùng lại clip đã tải); nam Hải Đăng của CIT
// Voice Studio chạy offline, khóa riêng tts/cit-hai-dang-… để không lẫn
// clip nam Hải Nam (Avibi) trước đây.
async function voiceKeys(
  lines: { text: string; gender: "male" | "female" }[],
): Promise<string[]> {
  const keys: string[] = [];
  for (const line of lines) {
    const tag = line.gender === "male" ? "cit-hai-dang" : "female";
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${tag}\n${line.text}`),
    );
    const hex = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    keys.push(`tts/${tag}-${hex}.mp3`);
  }
  return keys;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readVoiceCache(
  ctx: { blobs: { head: (k: string) => Promise<unknown>; getUrl: (k: string) => Promise<string> } },
  keys: string[],
): Promise<{ ok: boolean; url: string | null }[]> {
  return Promise.all(
    keys.map(async (key) => {
      const head = await ctx.blobs.head(key).catch(() => null);
      return head
        ? { ok: true, url: await ctx.blobs.getUrl(key) }
        : { ok: false, url: null };
    }),
  );
}


// Xưởng video là không gian riêng của chủ: dự án, lịch sử dựng, viết kịch
// bản và giọng đọc chỉ chủ đã xác thực mới dùng được.
function requireOwner(ctx: Ctx): void {
  if (!ctx.viewer?.isOwner) {
    throw new Error("Chỉ chủ Xưởng video mới dùng được tính năng này.");
  }
}

export const Actions = {
  listProjects: defineAction({
    description: "Liệt kê các dự án video đã lưu và lịch sử lần dựng gần đây.",
    request: z.object({}),
    response: z.object({
      projects: z.array(projectShape),
      renders: z.array(z.object({
        id: z.number(), projectId: z.number().nullable(), title: z.string(),
        kind: z.string(), orientation: z.string(), format: z.string(),
        durationSec: z.number(), createdAt: z.string(),
      })),
    }),
    async handler(ctx) {
      // Trang gọi action này ngay khi mở: người không phải chủ nhận danh
      // sách trống thay vì lỗi, và không thấy dự án nào của chủ.
      if (!ctx.viewer?.isOwner) return { projects: [], renders: [] };
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.projects).orderBy(desc(schema.projects.updatedAt)).limit(60);
      const renders = await db.select().from(schema.renders).orderBy(desc(schema.renders.id)).limit(20);
      return {
        projects: rows.map((r) => ({
          id: r.id, title: r.title, kind: r.kind, orientation: r.orientation,
          script: r.script, settings: r.settings,
          createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
        })),
        renders: renders.map((r) => ({
          id: r.id, projectId: r.projectId, title: r.title, kind: r.kind,
          orientation: r.orientation, format: r.format, durationSec: r.durationSec,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  saveProject: defineAction({
    description: "Lưu một dự án video (tạo mới khi id trống, cập nhật khi có id).",
    request: z.object({
      id: z.number().int().positive().nullable(),
      title: z.string().trim().min(1).max(160),
      kind: kindSchema,
      orientation: orientationSchema,
      script: z.string().max(30000),
      settings: z.string().max(9000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const now = new Date();
      if (args.id) {
        await db.update(schema.projects).set({
          title: args.title, kind: args.kind, orientation: args.orientation,
          script: args.script, settings: args.settings, updatedAt: now,
        }).where(eq(schema.projects.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db.insert(schema.projects).values({
        title: args.title, kind: args.kind, orientation: args.orientation,
        script: args.script, settings: args.settings, createdAt: now, updatedAt: now,
      }).returning();
      if (!row) throw new Error("Không lưu được dự án.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteProject: defineAction({
    description: "Xóa một dự án video đã lưu.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.projects).where(eq(schema.projects.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordRender: defineAction({
    description: "Ghi lại một lần dựng video thành công vào lịch sử.",
    request: z.object({
      projectId: z.number().int().positive().nullable(),
      title: z.string().trim().min(1).max(160),
      kind: kindSchema,
      orientation: orientationSchema,
      format: z.string().max(20),
      durationSec: z.number().min(0).max(3600),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.renders).values({
        projectId: args.projectId, title: args.title, kind: args.kind,
        orientation: args.orientation, format: args.format, durationSec: args.durationSec,
      }).returning();
      ctx.invalidateQueries();
      return { id: row?.id ?? 0 };
    },
  }),

  requestVoices: defineAction({
    description:
      "Xin giọng đọc cho từng câu (nam Hải Đăng của CIT Voice Studio chạy offline, nữ Khánh Linh vi_north_female_khanh_linh_callbot qua Avibi); câu đã có sẵn trả ngay, câu mới giao cho Muse của chủ Space tổng hợp rồi lưu lại.",
    request: z.object({
      lines: z
        .array(
          z.object({
            text: z.string().trim().min(1).max(600),
            gender: z.enum(["male", "female"]),
          }),
        )
        .min(1)
        .max(80),
    }),
    response: z.object({
      clips: z.array(
        z.object({ ok: z.boolean(), url: z.string().nullable() }),
      ),
      pending: z.number(),
      taskId: z.string().nullable(),
    }),
    async handler(ctx, args) {
      // Giọng đọc dùng khóa/quota Avibi (nữ) và máy CIT của chủ Space (nam):
      // chỉ chủ đã xác thực mới xin được, khách đều bị chặn.
      if (!ctx.viewer?.isOwner) {
        throw new Error("Chỉ chủ Xưởng video mới dùng được giọng đọc.");
      }
      const keys = await voiceKeys(args.lines);
      const clips = await readVoiceCache(ctx, keys);
      const missing = args.lines.filter((_, i) => !clips[i]?.ok);
      let taskId: string | null = null;
      if (missing.length > 0) {
        // Server của Space không chạm được kho khóa lẫn máy CIT cục bộ, nên
        // giao cho Muse của chủ Space: agent chạy helper connector
        // custom.avibi cho câu nữ (khóa trong kho bảo mật, gắn dạng
        // surrogate) và helper CIT offline cho câu nam, rồi gọi
        // saveVoiceClips.
        const missingKeys = await voiceKeys(missing);
        const dedupeKey = `voice-tts-${missingKeys.join("|")}`.slice(0, 400);
        // Mã một lần cho đúng việc này: chỉ tác vụ được giao mới biết mã,
        // saveVoiceClips đối chiếu mã + danh sách câu trước khi lưu.
        const token = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
        const db = ctx.db<typeof schema>();
        await db.insert(schema.voiceRequests).values({
          tokenHash: await sha256Hex(token),
          keysJson: JSON.stringify(missingKeys),
          expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
        });
        const femaleLines = missing.filter((l) => l.gender === "female");
        const maleLines = missing.filter((l) => l.gender === "male");
        const parts = [
          "Tổng hợp giọng đọc cho Xưởng video (slug xuong-video). Hai giọng cố định: nữ Khánh Linh qua Avibi, nam Hải Đăng của CIT Voice Studio chạy offline. Không dùng giọng nào khác.",
          "",
        ];
        if (femaleLines.length > 0) {
          parts.push(
            "CÂU NỮ — chạy helper của connector custom.avibi cho từng câu, song song tối đa 6 câu một lúc:",
            "python3 ~/workspace/custom-connectors/custom.avibi/bin/tts.py female <file-ra.mp3> <text>",
            "Helper đã cố định giọng female = vi_north_female_khanh_linh_callbot, model avibi-tts-pro-1.0, POST https://gateway.avibi.ai/v1/audio/speech. Không hỏi khóa API (khóa đã kết nối trong kho bảo mật).",
            `Danh sách câu nữ (JSON): ${JSON.stringify(femaleLines)}`,
            "",
          );
        }
        if (maleLines.length > 0) {
          parts.push(
            "CÂU NAM — chạy CIT Voice Studio offline trên máy này cho từng câu, lần lượt từng câu một (máy chủ giọng cục bộ chỉ xử lý một câu một lúc):",
            'python3 ~/workspace/cit-voice-studio/tts_nhat_phong.py --voice "Hải Đăng" <file-ra.mp3> <text>',
            "Helper tự khởi động máy chủ CIT cục bộ 127.0.0.1:8001 nếu chưa chạy và in một dòng JSON; ok:true là thành công. Giọng nam cố định là Hải Đăng của CIT — không thay giọng khác, không dùng Avibi cho câu nam, không cần mạng hay khóa API.",
            `Danh sách câu nam (JSON): ${JSON.stringify(maleLines)}`,
            "",
          );
        }
        parts.push(
          "Câu nào lỗi thì chạy lại một lần; vẫn lỗi thì bỏ qua câu đó.",
          "",
          `Xong, gọi action saveVoiceClips của Space xuong-video một lần với token "${token}" và clips gồm mỗi câu thành công: { text, gender, dataBase64: { "$file": "<đường dẫn file mp3>" } }, giữ nguyên text và gender như danh sách trên.`,
        );
        const message = parts.join("\n");
        const task = await ctx.agent.spawnTask(message, {
          expectsAction: "saveVoiceClips",
          dedupeKey,
        });
        if (!task.ok) {
          throw new Error(`Chưa giao được việc tổng hợp giọng: ${task.error}`);
        }
        taskId = task.taskId;
      }
      return { clips, pending: missing.length, taskId };
    },
  }),

  checkVoices: defineAction({
    description: "Kiểm tra câu nào đã có giọng đọc trong bộ nhớ đệm của Space.",
    request: z.object({
      lines: z
        .array(
          z.object({
            text: z.string().trim().min(1).max(600),
            gender: z.enum(["male", "female"]),
          }),
        )
        .min(1)
        .max(80),
    }),
    response: z.object({
      clips: z.array(
        z.object({ ok: z.boolean(), url: z.string().nullable() }),
      ),
      pending: z.number(),
    }),
    async handler(ctx, args) {
      if (!ctx.viewer?.isOwner) {
        throw new Error("Chỉ chủ Xưởng video mới xem được trạng thái giọng đọc.");
      }
      const keys = await voiceKeys(args.lines);
      const clips = await readVoiceCache(ctx, keys);
      return { clips, pending: clips.filter((c) => !c.ok).length };
    },
  }),

  voiceTaskStatus: defineAction({
    description: "Xem trạng thái việc tổng hợp giọng đọc đang chạy.",
    request: z.object({ taskId: z.string().min(1).max(200) }),
    response: z.object({ status: z.string() }),
    async handler(ctx, args) {
      if (!ctx.viewer?.isOwner) {
        throw new Error("Chỉ chủ Xưởng video mới xem được trạng thái giọng đọc.");
      }
      const result = await ctx.agent.status(args.taskId);
      return { status: result.status };
    },
  }),

  saveVoiceClips: defineAction({
    description:
      "Lưu các file giọng đọc đã tổng hợp vào bộ nhớ đệm của Space (Muse của chủ Space gọi sau khi chạy helper Avibi cho câu nữ và CIT offline cho câu nam).",
    request: z.object({
      token: z.string().min(1).max(200).optional(),
      clips: z
        .array(
          z.object({
            text: z.string().trim().min(1).max(600),
            gender: z.enum(["male", "female"]),
            dataBase64: z.string().min(100).max(3_000_000),
          }),
        )
        .min(1)
        .max(80),
    }),
    response: z.object({ saved: z.number() }),
    async handler(ctx, args) {
      const keys = await voiceKeys(args.clips);
      if (!ctx.viewer?.isOwner) {
        // Đường tác vụ Muse gọi lại không có viewer: chỉ nhận khi mang mã
        // một lần của một việc requestVoices đã giao và mọi clip đều thuộc
        // đúng danh sách câu của việc đó, còn hạn.
        if (!args.token) {
          throw new Error("Thiếu mã việc tổng hợp giọng.");
        }
        const db = ctx.db<typeof schema>();
        const tokenHash = await sha256Hex(args.token);
        const [row] = await db
          .select()
          .from(schema.voiceRequests)
          .where(eq(schema.voiceRequests.tokenHash, tokenHash))
          .limit(1);
        if (!row || row.expiresAt.getTime() < Date.now()) {
          throw new Error("Mã việc tổng hợp giọng không đúng hoặc đã hết hạn.");
        }
        const allowed = new Set(JSON.parse(row.keysJson) as string[]);
        if (!keys.every((k) => allowed.has(k))) {
          throw new Error("Clip không thuộc việc tổng hợp giọng đã giao.");
        }
        const remaining = [...allowed].filter((k) => !keys.includes(k));
        if (remaining.length === 0) {
          await db
            .delete(schema.voiceRequests)
            .where(eq(schema.voiceRequests.tokenHash, tokenHash));
        } else {
          await db
            .update(schema.voiceRequests)
            .set({ keysJson: JSON.stringify(remaining) })
            .where(eq(schema.voiceRequests.tokenHash, tokenHash));
        }
      }
      let saved = 0;
      await Promise.all(
        args.clips.map(async (clip, i) => {
          const key = keys[i];
          if (!key) return;
          const bytes = Uint8Array.from(atob(clip.dataBase64), (c) =>
            c.charCodeAt(0),
          );
          if (bytes.length < 1000) return;
          await ctx.blobs.put(key, bytes, { contentType: "audio/mpeg" });
          saved++;
        }),
      );
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  writeScript: defineAction({
    description: "Nhờ Muse viết kịch bản đúng định dạng của loại phim từ một ý tưởng ngắn.",
    request: z.object({
      idea: z.string().trim().min(3).max(2000),
      kind: kindSchema,
    }),
    response: z.object({ script: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const guide = FORMAT_GUIDE[args.kind] ?? FORMAT_GUIDE.anime ?? "";
      const script = await ctx.inference.complete(
        `Viết một kịch bản video tiếng Việt từ ý tưởng sau:\n\n${args.idea}\n\n${guide}\n\nChỉ trả về đúng nội dung kịch bản theo định dạng trên, không giải thích, không bọc trong dấu ba nháy ngược.`,
        {
          schema: z.string(),
          system: "Bạn là biên kịch video ngắn tiếng Việt. Viết tự nhiên, có cảm xúc, đúng chính tả và dấu tiếng Việt. Tuân thủ tuyệt đối định dạng được giao vì máy sẽ đọc kịch bản bằng chương trình.",
          timeout_secs: 120,
        },
      );
      return { script: script.trim() };
    },
  }),
} satisfies ActionsModule;
