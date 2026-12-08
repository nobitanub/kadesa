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
  NOT_IMPLEMENTED:
    "Fitur ini belum tersedia di Gate 2 — dibangun di Gate 3.",
  UNKNOWN: "Terjadi kesalahan. Coba lagi sebentar lagi.",
} as const;
