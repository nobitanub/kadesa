import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Notifikasi in-app (G3-R14 — tanpa email di Gate 3). Tulis server-only:
 * `notifications` tidak punya policy INSERT peran aplikasi.
 * Tipe allowlist §6.8 arsitektur — tipe di luar daftar ditolak pemanggil.
 */
export const NOTIFICATION_TYPES = [
  "task_assigned",
  "task_status_changed",
  "invitation_accepted",
  "invitation_received",
  "payment_proof_submitted",
  "payment_verified",
  "payment_rejected",
  /** F-35: jendela bayar 72 jam habis, faktur di-void (bukan langganan kedaluwarsa). */
  "payment_window_expired",
  "subscription_activated",
  "subscription_expired",
  "subscription_reminder",
  "subscription_suspended",
  "member_suspended",
  "ownership_transferred",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export async function createNotification(input: {
  workspaceId: string;
  recipientUserId: string;
  type: NotificationType;
  title: string;
  body?: string;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.from("notifications").insert({
      workspace_id: input.workspaceId,
      recipient_user_id: input.recipientUserId,
      type: input.type,
      title: input.title.slice(0, 200),
      body: (input.body ?? "").slice(0, 2000),
    });
  } catch {
    console.error("createNotification gagal (aksi tetap jalan)");
  }
}

/** Kirim ke semua anggota AKTIF workspace (kecuali yang dikecualikan). */
export async function notifyWorkspaceMembers(input: {
  workspaceId: string;
  type: NotificationType;
  title: string;
  body?: string;
  excludeUserId?: string;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("memberships")
      .select("user_id")
      .eq("workspace_id", input.workspaceId)
      .eq("status", "active");
    for (const row of data ?? []) {
      const userId = row.user_id as string;
      if (userId === input.excludeUserId) continue;
      await createNotification({
        workspaceId: input.workspaceId,
        recipientUserId: userId,
        type: input.type,
        title: input.title,
        body: input.body,
      });
    }
  } catch {
    console.error("notifyWorkspaceMembers gagal (aksi tetap jalan)");
  }
}

/** Kirim ke Owner workspace (untuk kejadian billing). */
export async function notifyBillingOwner(input: {
  workspaceId: string;
  type: NotificationType;
  title: string;
  body?: string;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("memberships")
      .select("user_id")
      .eq("workspace_id", input.workspaceId)
      .eq("role", "owner")
      .eq("status", "active");
    for (const row of data ?? []) {
      await createNotification({
        workspaceId: input.workspaceId,
        recipientUserId: row.user_id as string,
        type: input.type,
        title: input.title,
        body: input.body,
      });
    }
  } catch {
    console.error("notifyBillingOwner gagal (aksi tetap jalan)");
  }
}
