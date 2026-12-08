/**
 * Bentuk hasil standar Server Action (Gate 1 §4.1 butir 5):
 *   { ok: true; data: T } | { ok: false; error: { code, message, fieldErrors? } }
 * Tanpa stack trace, error SQL, secret, atau detail otorisasi internal.
 */
export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        fieldErrors?: Record<string, string[]>;
      };
    };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(
  code: string,
  message: string,
  fieldErrors?: Record<string, string[]>,
): ActionResult<never> {
  return { ok: false, error: { code, message, fieldErrors } };
}

/** Kode error kanonik (pesan ramah pengguna, tanpa detail internal). */
export const ERROR_MESSAGES = {
  UNAUTHENTICATED: "Anda harus masuk terlebih dahulu.",
  FORBIDDEN: "Anda tidak memiliki akses untuk tindakan ini.",
  NOT_FOUND: "Data tidak ditemukan.",
  VALIDATION: "Periksa kembali isian Anda.",
  UNKNOWN: "Terjadi kesalahan. Coba lagi sebentar lagi.",
  SUBSCRIPTION_REQUIRED:
    "Langganan belum aktif — selesaikan pembayaran di halaman Langganan.",
  RATE_LIMITED: "Terlalu banyak percobaan — coba lagi sebentar lagi.",
  CONFLICT: "Data sudah berubah — muat ulang dan coba lagi.",
  PAYMENT_WINDOW_EXPIRED:
    "Jendela bayar sudah habis — buat checkout baru.",
  DUAL_CONTROL_VIOLATION:
    "Verifikasi dan persetujuan harus oleh dua operator berbeda.",
  INVITATION_EMAIL_FAILED:
    "Email undangan gagal terkirim (limit email proyek 2/jam) — coba kirim ulang nanti.",
} as const;

/** Kode error yang boleh dilempar sebagai Error(message = kode) oleh guard. */
export const THROWABLE_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "SUBSCRIPTION_REQUIRED",
  "RATE_LIMITED",
  "CONFLICT",
  "PAYMENT_WINDOW_EXPIRED",
  "DUAL_CONTROL_VIOLATION",
  "INVITATION_EMAIL_FAILED",
  "UNKNOWN",
] as const;

/**
 * Ubah Error yang dilempar guard (message = kode kanonik) menjadi
 * ActionResult gagal. Error tak dikenal → UNKNOWN (tanpa detail internal).
 */
export function failFromThrown(error: unknown): ActionResult<never> {
  if (error instanceof Error) {
    const code = error.message as keyof typeof ERROR_MESSAGES;
    if (
      (THROWABLE_ERROR_CODES as readonly string[]).includes(error.message) &&
      ERROR_MESSAGES[code]
    ) {
      return fail(code, ERROR_MESSAGES[code]);
    }
  }
  return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);
}
