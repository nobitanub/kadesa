import type { Role } from "@/lib/permissions/roles";

export interface Workspace {
  id: string;
  name: string;
  /**
   * Nama desa — dipetakan dari kolom `workspaces.village_name` di 0001
   * (perbaikan F-01). Nama field aplikasi tetap `desa` (dipakai form
   * setup); tidak ada kolom `desa` di database.
   */
  desa?: string | null;
  createdAt: string;
}

export interface MyWorkspace extends Workspace {
  role: Role;
}

export interface DashboardSummary {
  agendaHariIni: number;
  tugasAktif: number;
  tugasTerlambat: number;
  programBerjalan: number;
}
