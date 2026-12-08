import { z } from "zod";

/** S01 — login (email + kata sandi). */
export const loginSchema = z.object({
  email: z.string().email("Masukkan alamat email yang valid."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

export type LoginInput = z.infer<typeof loginSchema>;

/** S02 — minta tautan reset password. */
export const requestResetSchema = z.object({
  email: z.string().email("Masukkan alamat email yang valid."),
});

export type RequestResetInput = z.infer<typeof requestResetSchema>;

/** S02 — atur kata sandi baru (callback reset). */
export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .regex(/[A-Za-z]/, "Kata sandi harus mengandung huruf.")
      .regex(/[0-9]/, "Kata sandi harus mengandung angka."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Konfirmasi kata sandi tidak cocok.",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** Daftar Owner baru (S01): email + kata sandi + nama tampilan. */
export const signUpSchema = z
  .object({
    email: z.string().email("Masukkan alamat email yang valid."),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .regex(/[A-Za-z]/, "Kata sandi harus mengandung huruf.")
      .regex(/[0-9]/, "Kata sandi harus mengandung angka."),
    confirmPassword: z.string(),
    displayName: z
      .string()
      .trim()
      .min(3, "Nama tampilan minimal 3 karakter.")
      .max(80, "Nama tampilan maksimal 80 karakter."),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Konfirmasi kata sandi tidak cocok.",
    path: ["confirmPassword"],
  });

export type SignUpInput = z.infer<typeof signUpSchema>;

/**
 * S03 — terima undangan (G3-R07): HANYA invitation_id. Tanpa token,
 * tanpa password — kata sandi diatur lewat alur Supabase invite;
 * token_hash dibaca server via admin client + RPC accept_invitation.
 */
export const acceptInviteSchema = z.object({
  invitation_id: z.string().uuid("Undangan tidak valid."),
});

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;

/** S03 — tolak undangan. */
export const declineInvitationSchema = z.object({
  invitation_id: z.string().uuid("Undangan tidak valid."),
});

export type DeclineInvitationInput = z.infer<typeof declineInvitationSchema>;

/** Kirim ulang email verifikasi. */
export const resendVerificationSchema = z.object({
  email: z.string().email("Masukkan alamat email yang valid."),
});

export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

/** Verifikasi MFA TOTP (6 digit). */
export const verifyMfaSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Kode MFA harus 6 digit."),
});

export type VerifyMfaInput = z.infer<typeof verifyMfaSchema>;
