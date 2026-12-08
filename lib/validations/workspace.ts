import { z } from "zod";

/** Nama workspace: 3–80 karakter (mengikuti aturan nama profil Gate 1 §4.2). */
export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Nama workspace minimal 3 karakter.")
    .max(80, "Nama workspace maksimal 80 karakter."),
  desa: z.string().trim().max(80, "Nama desa maksimal 80 karakter.").optional(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

/**
 * Undangan anggota: email + peran BUKAN Owner dan BUKAN Admin (Gate 1 §4.2,
 * A5 C-4, perbaikan F-13 Gate 2). Peran `admin` TIDAK dapat diundang —
 * Admin hanya dibuat Owner lewat perubahan membership langsung; skema
 * `invitations` di 0001 juga melarangnya (CHECK diperketat di 0008).
 * Fungsi `inviteMember` sudah diimplementasikan di
 * `modules/workspace/actions.ts` (Gate 3) — komentar lama yang menyebutnya
 * belum diimplementasikan sudah dikoreksi (F-34).
 */
export const inviteMemberSchema = z.object({
  email: z.string().email("Masukkan alamat email yang valid."),
  role: z.enum(["editor", "coordinator", "member", "auditor"], {
    errorMap: () => ({ message: "Peran tidak valid." }),
  }),
});

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

/** Pengaturan workspace (S18): nama/desa/timezone + preferensi notifikasi. */
export const updateWorkspaceSettingsSchema = z.object({
  name: z.string().trim().min(3).max(80).optional(),
  village_name: z.string().trim().min(1).max(120).optional(),
  district_name: z.string().trim().max(120).nullable().optional(),
  regency_name: z.string().trim().max(120).nullable().optional(),
  province_name: z.string().trim().max(120).nullable().optional(),
  timezone: z.string().min(1).max(60).optional(),
  notification_prefs: z
    .object({
      task_assigned: z.boolean().optional(),
      task_status_changed: z.boolean().optional(),
      payment_status_changed: z.boolean().optional(),
      invitation_accepted: z.boolean().optional(),
      subscription_reminder: z.boolean().optional(),
    })
    .strict()
    .optional(),
});

export type UpdateWorkspaceSettingsInput = z.infer<typeof updateWorkspaceSettingsSchema>;

/** Ubah peran anggota (bukan Owner; Admin hanya kelola member/editor/coordinator). */
export const updateMemberRoleSchema = z.object({
  member_user_id: z.string().uuid(),
  role: z.enum(["admin", "editor", "coordinator", "member", "auditor"]),
});

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

/** Nonaktifkan anggota — wajib alih tugas ke anggota aktif lain. */
export const suspendMemberSchema = z.object({
  member_user_id: z.string().uuid(),
  reassign_to_user_id: z.string().uuid(),
});

export type SuspendMemberInput = z.infer<typeof suspendMemberSchema>;

/** Aktifkan kembali anggota yang dinonaktifkan. */
export const reactivateMemberSchema = z.object({
  member_user_id: z.string().uuid(),
});

export type ReactivateMemberInput = z.infer<typeof reactivateMemberSchema>;

/** Alih kepemilikan workspace (Owner saja, konfirmasi eksplisit). */
export const transferOwnershipSchema = z.object({
  new_owner_user_id: z.string().uuid(),
  confirm: z.literal(true),
});

export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;

/** Pilih workspace aktif (disimpan server-side di profiles). */
export const setActiveWorkspaceSchema = z.object({
  workspace_id: z.string().uuid(),
});

export type SetActiveWorkspaceInput = z.infer<typeof setActiveWorkspaceSchema>;

/** Kirim ulang / cabut undangan — hanya invitation_id. */
export const invitationIdSchema = z.object({
  invitation_id: z.string().uuid("Undangan tidak valid."),
});

export type InvitationIdInput = z.infer<typeof invitationIdSchema>;
