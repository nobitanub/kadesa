import type {
  EventStatus,
  ProgramStatus,
  TaskStatus,
} from "@/modules/candidate/types";

/**
 * Mesin status (G3-R24) — logika murni, diuji unit.
 * Program: completed→active DITOLAK; archived terminal.
 * Tugas: cancelled terminal mutlak; done→in_progress (buka lagi) hanya
 * Owner/Admin/Editor/Coordinator (dicek aksi, bukan di sini).
 * Agenda: completed HANYA via recordEventOutcome (changeEventStatus ke
 * completed ditolak di aksi); cancelled/completed terminal.
 */

const PROGRAM_TRANSITIONS: Record<ProgramStatus, ProgramStatus[]> = {
  idea: ["planned", "archived"],
  planned: ["active", "archived"],
  active: ["paused", "completed", "archived"],
  paused: ["active", "completed", "archived"],
  completed: ["archived"],
  archived: [],
};

export function isLegalProgramTransition(
  from: ProgramStatus,
  to: ProgramStatus,
): boolean {
  if (from === to) return false;
  return PROGRAM_TRANSITIONS[from].includes(to);
}

export function isLegalTaskTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return false;
  if (from === "cancelled") return false; // terminal mutlak
  if (from === "done") return to === "in_progress"; // buka lagi saja
  return ["todo", "in_progress", "blocked", "done", "cancelled"].includes(to);
}

/** Apakah pembukaan lagi tugas selesai butuh peran istimewa (bukan Member). */
export function taskReopenNeedsPrivilegedRole(from: TaskStatus, to: TaskStatus): boolean {
  return from === "done" && to === "in_progress";
}

const EVENT_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  planned: ["confirmed", "cancelled"],
  confirmed: ["planned", "cancelled"],
  completed: [],
  cancelled: [],
};

export function isLegalEventTransition(from: EventStatus, to: EventStatus): boolean {
  if (from === to) return false;
  if (to === "completed") return false; // hanya via recordEventOutcome
  return EVENT_TRANSITIONS[from].includes(to);
}

/** "Terlambat" = due_at < hari ini (WIB), bukan <= (Gate 1 §1.4). */
export function todayJakartaDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
