/**
 * Username anggota (model anggota langsung, 2026-12-09).
 *
 * Anggota tim tidak memakai email: owner membuatkan akun dengan
 * username + kata sandi sementara. Di belakang layar akun Supabase
 * Auth memakai email sintetis internal `<username>@anggota.kadesa.test`
 * yang tidak pernah ditampilkan ke pengguna dan tidak pernah dikirimi
 * email. Username unik global (indeks unik case-insensitive di
 * migrasi 0010) sehingga pemetaan username -> email sintetis selalu
 * satu-satu dan login tidak perlu lookup yang membocorkan keberadaan
 * akun.
 */

/** Huruf kecil/angka/titik/underscore, 3–30 karakter, diawali huruf/angka. */
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._]{2,29}$/;

export const USERNAME_MESSAGE =
  "Username 3–30 karakter: huruf kecil, angka, titik, atau underscore.";

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(value));
}

/** Domain internal akun anggota — bukan alamat email sungguhan. */
export const MEMBER_EMAIL_DOMAIN = "anggota.kadesa.test";

export function syntheticEmailForUsername(username: string): string {
  return `${normalizeUsername(username)}@${MEMBER_EMAIL_DOMAIN}`;
}

/**
 * Ubah isian login ("Email atau username") menjadi email Auth.
 * Mengandung "@" -> diperlakukan sebagai email (owner lama);
 * selain itu username anggota -> email sintetis.
 */
export function loginIdentifierToEmail(identifier: string): string {
  const value = identifier.trim().toLowerCase();
  return value.includes("@") ? value : syntheticEmailForUsername(value);
}
