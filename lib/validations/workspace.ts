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
 * Fungsi `inviteMember` sendiri masih NOT_IMPLEMENTED (Gate 3).
 */
export const inviteMemberSchema = z.object({
  email: z.string().email("Masukkan alamat email yang valid."),
  role: z.enum(["editor", "coordinator", "member", "auditor"], {
    errorMap: () => ({ message: "Peran tidak valid." }),
  }),
});

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
