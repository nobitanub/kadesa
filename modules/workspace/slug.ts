/**
 * Slug workspace — turunan deterministik dari nama (Gate 2, perbaikan F-01).
 *
 * Kolom `workspaces.slug` di 0001 bersifat NOT NULL + UNIQUE, jadi Server
 * Action wajib mengisinya (bukan client). Slug hanya dipakai sebagai
 * pengenal ramah-URL; kunci utama tetap `id` (UUID).
 *
 * Aturan: huruf kecil, diakritik dilucuti (é → e), pemisah non-alfanumerik
 * menjadi satu `-`, tanpa `-` di ujung, maksimal 60 karakter. Bila nama
 * tidak menyisakan karakter valid, jatuh ke `"workspace"`. Keunikan
 * (tabrakan slug) ditangani pemanggil dengan akhiran `-2`, `-3`, …
 * (lihat `createWorkspace` di `actions.ts`), bukan di sini.
 */
export function toWorkspaceSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug || "workspace";
}
