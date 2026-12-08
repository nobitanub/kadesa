/**
 * Registry modul platform (ADR 0001/0002).
 * Candidate aktif default; Governance dormant sampai aktivasi eksplisit.
 * Entitlement diperiksa server-side di setiap route/action — feature flag
 * UI BUKAN kontrol keamanan.
 */

export type ModuleId = "candidate" | "governance";

export interface ModuleInfo {
  id: ModuleId;
  name: string;
  description: string;
  /** Status di workspace ini. */
  status: "active" | "locked";
}

export const MODULE_CATALOG: ModuleInfo[] = [
  {
    id: "candidate",
    name: "Calon",
    description: "Agenda, tugas, program, dokumen, dan laporan tim calon.",
    status: "active",
  },
  {
    id: "governance",
    name: "Kepala Desa (Governance)",
    description:
      "Alur kerja kepala desa — pasca-MVP, opt-in eksplisit owner.",
    status: "locked",
  },
];

export function getModule(id: ModuleId): ModuleInfo | undefined {
  return MODULE_CATALOG.find((m) => m.id === id);
}
