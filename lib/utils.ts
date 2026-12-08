import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Format tanggal Indonesia, zona Asia/Jakarta (UX_SPEC §8). */
export function formatTanggal(date: Date | string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(date));
}

/** Format jam Indonesia, mis. "09.30 WIB" (UX_SPEC §8). */
export function formatJam(date: Date | string): string {
  return (
    new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(date)) + " WIB"
  );
}

/** Format rupiah, mis. "Rp899.000". */
export function formatRupiah(n: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n);
}

/**
 * Escape input pengguna untuk pola `ilike` PostgREST (S-13): `%`, `_`,
 * dan `\` adalah wildcard/escape di LIKE — tanpa escape, input bisa
 * memperluas pencarian melebihi maksud dan memperlambat query.
 */
export function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Escape satu field CSV (S-13): RFC 4180 + netralisasi formula injection.
 * Field yang diawali `=`, `+`, `-`, `@` (termasuk setelah spasi/tab)
 * diawali `'` supaya Excel/Sheets tidak mengeksekusinya sebagai formula.
 */
export function escapeCsvField(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  const guarded = /^[ \t]*[=+\-@]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}

/** Inisial avatar dari nama — avatar SELALU inisial (G1-R03). */
export function inisial(nama: string): string {
  const bagian = nama.trim().split(/\s+/).filter(Boolean);
  if (bagian.length === 0) return "?";
  if (bagian.length === 1) return bagian[0].slice(0, 2).toUpperCase();
  return (bagian[0][0] + bagian[1][0]).toUpperCase();
}
