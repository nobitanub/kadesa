import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Penulis audit (server-only). `audit_logs`, `subscription_audit_logs`,
 * `subscription_events`, `module_audit_events` TIDAK punya policy INSERT
 * untuk peran aplikasi — ditulis lewat admin client di sisi server.
 * Metadata: allowlist saja (id, judul/kode, status lama→baru) — tanpa isi
 * file, tanpa data pribadi utuh. Nilai non-primitif dibuang.
 */
export type AuditMetadata = Record<string, string | number | boolean | null>;

export function sanitizeMetadata(
  metadata: Record<string, unknown> | undefined,
): AuditMetadata {
  const out: AuditMetadata = {};
  if (!metadata) return out;
  for (const [key, value] of Object.entries(metadata)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      out[key] = value;
    }
  }
  return out;
}

export async function writeAuditLog(input: {
  workspaceId: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.from("audit_logs").insert({
      workspace_id: input.workspaceId,
      actor_user_id: input.actorUserId,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      metadata: sanitizeMetadata(input.metadata),
    });
  } catch (error) {
    // Audit tidak boleh menggagalkan aksi bisnis; kegagalan tulis audit
    // hanya dicatat di log server (bukan dilempar ke pengguna) — S-12:
    // kegagalan audit harus TERLIHAT, bukan ditelan diam-diam.
    console.error(
      `writeAuditLog gagal action=${input.action} error=${error instanceof Error ? error.message : "unknown"} (aksi tetap jalan)`,
    );
  }
}

export async function writeSubscriptionAudit(input: {
  subscriptionId: string | null;
  workspaceId: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.from("subscription_audit_logs").insert({
      subscription_id: input.subscriptionId,
      workspace_id: input.workspaceId,
      actor_user_id: input.actorUserId,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      metadata: sanitizeMetadata(input.metadata),
    });
  } catch (error) {
    console.error(
      `writeSubscriptionAudit gagal action=${input.action} error=${error instanceof Error ? error.message : "unknown"} (aksi tetap jalan)`,
    );
  }
}

export async function writeSubscriptionEvent(input: {
  subscriptionId: string;
  workspaceId: string;
  eventType: string;
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.from("subscription_events").insert({
      subscription_id: input.subscriptionId,
      workspace_id: input.workspaceId,
      event_type: input.eventType,
      actor_user_id: input.actorUserId ?? null,
      metadata: sanitizeMetadata(input.metadata),
    });
  } catch (error) {
    console.error(
      `writeSubscriptionEvent gagal event=${input.eventType} error=${error instanceof Error ? error.message : "unknown"} (aksi tetap jalan)`,
    );
  }
}

/**
 * Jejak audit PLATFORM (S-12, tabel `platform_audit_logs` 0009 §12):
 * untuk peristiwa tanpa workspace — `login_failed`, `mfa_enabled`,
 * `mfa_disabled`, `price_published`, pemberian/pencabutan scope operator.
 * `workspace_id` nullable (tanpa FK wajib); ditulis lewat admin client.
 * Kegagalan tulis dicatat di log server dengan detail secukupnya — aksi
 * bisnis tetap jalan, tetapi kegagalan audit TIDAK lagi ditelan diam-diam.
 */
export async function writePlatformAuditLog(input: {
  workspaceId?: string | null;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("platform_audit_logs").insert({
      workspace_id: input.workspaceId ?? null,
      actor_user_id: input.actorUserId,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      metadata: sanitizeMetadata(input.metadata),
    });
    if (error) {
      console.error(
        `writePlatformAuditLog gagal action=${input.action} error=${error.message}`,
      );
    }
  } catch (error) {
    console.error(
      `writePlatformAuditLog gagal action=${input.action} error=${error instanceof Error ? error.message : "unknown"}`,
    );
  }
}
