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
    password: z.string().min(8, "Kata sandi minimal 8 karakter."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Konfirmasi kata sandi tidak cocok.",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** S03 — terima undangan: buat kata sandi. Token divalidasi server-side. */
export const acceptInviteSchema = z
  .object({
    token: z.string().min(1, "Token undangan tidak valid."),
    password: z.string().min(8, "Kata sandi minimal 8 karakter."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Konfirmasi kata sandi tidak cocok.",
    path: ["confirmPassword"],
  });

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
