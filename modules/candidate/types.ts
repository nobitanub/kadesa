/**
 * Modul Calon (MVP) — tipe & label kanonik.
 * Sumber: Gate 1 §3.2 (enum), §1.4 butir 12 (label status kanonik).
 * Satu tabel kanonik enum ↔ label UI; JANGAN ada label lain di UI.
 */

export type ProgramStatus =
  | "idea"
  | "planned"
  | "active"
  | "paused"
  | "completed"
  | "archived";

export const PROGRAM_STATUS_LABELS: Record<ProgramStatus, string> = {
  idea: "Ide",
  planned: "Terjadwal",
  active: "Dikerjakan",
  paused: "Dijeda",
  completed: "Selesai",
  archived: "Diarsipkan",
};

export type TaskStatus =
  | "todo"
  | "in_progress"
  | "blocked"
  | "done"
  | "cancelled";

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "Belum dimulai",
  in_progress: "Dikerjakan",
  blocked: "Dijeda",
  done: "Selesai",
  cancelled: "Dibatalkan",
};

export type TaskPriority = "low" | "normal" | "high" | "urgent";

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Rendah",
  normal: "Normal",
  high: "Tinggi",
  urgent: "Mendesak",
};

export type EventStatus =
  | "planned"
  | "confirmed"
  | "completed"
  | "cancelled";

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  planned: "Terjadwal",
  confirmed: "Dikonfirmasi",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};

/** 8 kategori program kanonik (Gate 1 T-6). */
export const PROGRAM_CATEGORIES = [
  "Infrastruktur",
  "Ekonomi & UMKM",
  "Kesehatan",
  "Pendidikan",
  "Sosial & Keagamaan",
  "Lingkungan",
  "Pemuda & Olahraga",
  "Lainnya",
] as const;

/** 6 kategori dokumen kanonik (Gate 1 T-6). Visibilitas default: private. */
export const DOCUMENT_CATEGORIES = [
  "Identitas",
  "Visi-misi",
  "Program",
  "Agenda/Notulen",
  "Surat",
  "Lainnya",
] as const;

export type DocumentVisibility = "private" | "team" | "public";

/**
 * Rumus kanonik (Gate 1 §1.4):
 *  - "terlambat": due_at < hari ini (Asia/Jakarta), BUKAN <=.
 *  - progres program: selesai ÷ bukan-dibatalkan.
 */
export function isOverdue(dueAt: string | Date, now = new Date()): boolean {
  const due = new Date(dueAt);
  const todayJakarta = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const dueJakarta = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(due);
  return dueJakarta < todayJakarta;
}

export function programProgress(done: number, notCancelled: number): number {
  if (notCancelled <= 0) return 0;
  return done / notCancelled;
}
