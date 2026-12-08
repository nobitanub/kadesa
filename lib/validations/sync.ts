import { z } from "zod";
import { updateTaskSchema } from "@/lib/validations/task";
import { updateEventSchema } from "@/lib/validations/event";
import { updateProgramSchema } from "@/lib/validations/program";

/** Entitas yang boleh masuk push (protokol §2) — G2-R06 menang (G3-R10):
 *  hanya task/event/program yang bisa diterapkan; document_meta,
 *  vision_mission_item, candidate_profile ditolak handler dengan
 *  rejected/not_syncable_offline. */
export const SYNCABLE_ENTITIES = ["task", "event", "program"] as const;
export const SYNC_ENTITY_TYPES = [
  "task",
  "event",
  "program",
  "document_meta",
  "vision_mission_item",
  "candidate_profile",
] as const;

export function isSyncableOfflineEntity(entity: string): boolean {
  return (SYNCABLE_ENTITIES as readonly string[]).includes(entity);
}

export const syncOpSchema = z.object({
  op_id: z.string().uuid(),
  entity_type: z.enum(SYNC_ENTITY_TYPES),
  entity_local_id: z.string().min(1).max(100),
  entity_server_id: z.string().uuid().optional().nullable(),
  operation: z.enum(["create", "update", "change_status", "cancel", "archive"]),
  base_version: z.number().int().positive().optional().nullable(),
  payload: z.record(z.unknown()),
  client_updated_at: z.string().datetime({ offset: true }),
});

export type SyncOpInput = z.infer<typeof syncOpSchema>;

export const syncPushBodySchema = z.object({
  ops: z.array(syncOpSchema).min(1).max(50),
});

export type SyncPushBodyInput = z.infer<typeof syncPushBodySchema>;

export const syncPullQuerySchema = z.object({
  since_updated_at: z.string().datetime({ offset: true }).optional(),
  since_id: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export type SyncPullQueryInput = z.infer<typeof syncPullQuerySchema>;

export const syncResolveConflictSchema = z.object({
  conflict_id: z.string().uuid(),
  resolution: z.enum(["keep_server", "keep_client", "merged"]),
  merged_payload: z.record(z.unknown()).optional(),
});

export type SyncResolveConflictInput = z.infer<typeof syncResolveConflictSchema>;

/** Field konten yang boleh diubah lewat resolusi konflik (S-04). */
export const SYNC_CONFLICT_CONTENT_FIELDS: Record<string, string[]> = {
  task: ["title", "description", "priority", "due_at", "program_id", "event_id"],
  event: ["title", "description", "location_text", "starts_at", "ends_at", "program_id", "participants"],
  program: ["title", "description", "category", "start_date", "end_date"],
};

const SYNC_UPDATE_SCHEMAS: Record<
  string,
  { safeParse: (v: unknown) => { success: boolean; data?: Record<string, unknown> } }
> = {
  task: updateTaskSchema,
  event: updateEventSchema,
  program: updateProgramSchema,
};

/**
 * S-04: validasi nilai `merged_payload` / `client_payload` dengan skema
 * update yang sama seperti syncPush — sebelumnya hanya nama field yang
 * disaring, nilainya lolos mentah (tanggal liar, enum liar, judul terlalu
 * panjang). Kembalikan patch yang sudah tervalidasi + tersaring allowlist,
 * atau null bila tidak ada field valid.
 */
export function validateConflictPatch(
  entity: string,
  payload: Record<string, unknown>,
  serverId: string,
): Record<string, unknown> | null {
  const schema = SYNC_UPDATE_SCHEMAS[entity];
  if (!schema) return null;
  const parsed = schema.safeParse({ ...payload, [`${entity}_id`]: serverId });
  if (!parsed.success || !parsed.data) return null;
  const allowed = SYNC_CONFLICT_CONTENT_FIELDS[entity] ?? [];
  const patch: Record<string, unknown> = {};
  for (const field of allowed) {
    if (parsed.data[field] !== undefined) patch[field] = parsed.data[field];
  }
  return Object.keys(patch).length > 0 ? patch : null;
}
