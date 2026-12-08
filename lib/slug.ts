/**
 * Slug deterministik dari nama (dipakai workspace + slug profil calon).
 * Aturan: huruf kecil, diakritik dilucuti, pemisah non-alfanumerik menjadi
 * satu `-`, tanpa `-` di ujung, maksimal 60 karakter. Bila nama tidak
 * menyisakan karakter valid, jatuh ke fallback yang diberikan pemanggil.
 */
export function toSlug(name: string, fallback = "workspace"): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug || fallback;
}
