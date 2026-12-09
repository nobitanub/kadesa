import { z } from "zod";
import { isValidUsername } from "@/lib/auth/username";

/**
 * S01 — login ("Email atau username" + kata sandi).
 * Owner lama masuk pakai email; anggota tim masuk pakai username
 * (dipetakan server-side ke email sintetis internal).
 */
export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Email atau username wajib diisi.")
    .refine(
      (v) =>
        v.includes("@")
          ? z.string().email().safeParse(v).success
          : isValidUsername(v),
      "Masukkan email atau username yang valid.",
    ),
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
