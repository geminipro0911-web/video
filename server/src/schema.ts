import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  kind: text("kind", { enum: ["anime", "kich_tinh", "ke_chuyen", "ke_2d", "ve_tay"] }).notNull(),
  orientation: text("orientation", { enum: ["portrait", "landscape"] }).notNull(),
  script: text("script").notNull(),
  settings: text("settings").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// Việc tổng hợp giọng đang chờ: mã một lần (lưu dạng băm) giao cho Muse của
// chủ Space; saveVoiceClips chỉ nhận clip thuộc đúng việc đã giao.
export const voiceRequests = sqliteTable("voice_requests", {
  tokenHash: text("token_hash").primaryKey(),
  keysJson: text("keys_json").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const renders = sqliteTable("renders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id"),
  title: text("title").notNull(),
  kind: text("kind").notNull(),
  orientation: text("orientation").notNull(),
  format: text("format").notNull(),
  durationSec: real("duration_sec").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
