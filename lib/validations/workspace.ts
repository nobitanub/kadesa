import { z } from "zod";
import {
  normalizeUsername,
  USERNAME_MESSAGE,
  USERNAME_PATTERN,
} from "@/lib/auth/username";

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
 * Tambah anggota langsung (model 2026-12-09, menggantikan undangan
 * email): owner/admin membuatkan akun anggota — nama, username unik
 * global, peran BUKAN Owner. Peran `admin` hanya boleh dibuat Owner
 * (ditegakkan server action, selaras A5 C-4). Kata sandi sementara
 * dibuat sistem dan ditampilkan sekali; anggota wajib menggantinya
 * saat login pertama.
 */
export const createMemberAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Nama anggota minimal 3 karakter.")
    .max(80, "Nama anggota maksimal 80 karakter."),
  username: z
    .string()
    .transform(normalizeUsername)
    .refine((v) => USERNAME_PATTERN.test(v), USERNAME_MESSAGE),
  role: z.enum(["admin", "editor", "coordinator", "member", "auditor"], {
    errorMap: () => ({ message: "Peran tidak valid." }),
  }),
});

export type CreateMemberAccountInput = z.infer<typeof createMemberAccountSchema>;

/** Reset kata sandi anggota oleh owner/admin (kata sandi sementara baru). */
export const resetMemberPasswordSchema = z.object({
  member_user_id: z.string().uuid(),
});

export type ResetMemberPasswordInput = z.infer<typeof resetMemberPasswordSchema>;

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
