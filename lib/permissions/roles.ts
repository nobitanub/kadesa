/**
 * Peran & kapabilitas — MATRIKS PRODUKSI (Gate 1 G1-R05).
 * Sumber: API_CONTRACT §3 + DATA_MODEL §6 + tambahan A5 (T-1–T-4).
 * Matriks peran Space BUKAN matriks produksi.
 *
 * Peran (6): owner, admin, editor, coordinator, member, auditor.
 * Aturan UI (Gate 1 §1.4 butir 13): tombol di luar hak peran TIDAK
 * DITAMPILKAN (bukan disabled) — plus penegakan server-side di setiap
 * route/action (RLS defense-in-depth, ADR 0004).
 */

export type Role =
  | "owner"
  | "admin"
  | "editor"
  | "coordinator"
  | "member"
  | "auditor";

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Pemilik",
  admin: "Admin",
  editor: "Editor",
  coordinator: "Koordinator",
  member: "Anggota",
  auditor: "Auditor",
};

/**
 * Kapabilitas. Tambahan A5 (Gate 1 §1.7):
 *  T-1 `publish` — terpisah, Owner/Admin saja.
 *  T-3 `billing` — eksplisit, default Owner.
 *  T-4 `activateModule` — eksplisit, Owner saja.
 *  T-2 "limited"/"assigned": member hanya atas tugas yang ditugaskan
 *  kepadanya; auditor read-only penuh.
 */
export type Capability =
  | "publish"
  | "billing"
  | "activateModule"
  | "manageMembers"
  | "manageWorkspace"
  | "exportReport"
  | "manageDocuments"
  | "manageTasks"
  | "managePrograms"
  | "manageEvents";

const ROLE_CAPABILITIES: Record<Role, Capability[]> = {
  owner: [
    "publish",
    "billing",
    "activateModule",
    "manageMembers",
    "manageWorkspace",
    "exportReport",
    "manageDocuments",
    "manageTasks",
    "managePrograms",
    "manageEvents",
  ],
  admin: [
    "publish",
    "manageMembers",
    "manageWorkspace",
    "exportReport",
    "manageDocuments",
    "manageTasks",
    "managePrograms",
    "manageEvents",
  ],
  editor: [
    "manageDocuments",
    "manageTasks",
    "managePrograms",
    "manageEvents",
  ],
  coordinator: ["manageTasks", "managePrograms", "manageEvents"],
  member: ["manageTasks"],
  auditor: ["exportReport"],
};

export function hasCapability(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}

/** Apakah user boleh mengelola anggota (dipakai UI kondisional S14).
 *  Ditaruh di sini (bukan modules/workspace/actions.ts) karena file
 *  "use server" tidak boleh mengekspor fungsi sinkron — build Next.js
 *  menolaknya ("Server Actions must be async functions"). */
export function canManageMembers(role: Role): boolean {
  return hasCapability(role, "manageMembers");
}

/** Owner tidak dapat dihapus/dinonaktifkan (Gate 1 §4.2). */
export function isProtectedRole(role: Role): boolean {
  return role === "owner";
}
