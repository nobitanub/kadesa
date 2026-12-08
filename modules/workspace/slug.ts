import { toSlug } from "@/lib/slug";

/**
 * Slug workspace — turunan deterministik dari nama (Gate 2, perbaikan F-01).
 * Implementasi di `lib/slug.ts` (dipakai juga slug profil calon);
 * file ini mempertahankan nama ekspor lama.
 */
export function toWorkspaceSlug(name: string): string {
  return toSlug(name, "workspace");
}
