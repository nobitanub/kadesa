import { LAST_WORKSPACE_ID_KEY } from "./types";

/**
 * Status sinkron yang ditampilkan di UI (F-04, QA Gate 2).
 *
 * Tanpa workspace id, antrean IndexedDB tidak bisa dibaca — jadi status
 * TIDAK BOLEH mengklaim "Tersinkron" (pendingCount 0 saat itu bukan bukti
 * antrean kosong, melainkan bukti antrean tidak terbaca). Keadaan itu
 * bernama "unknown" dan dilabeli jujur di UI.
 */
export type SyncDisplayState = "online" | "offline" | "pending" | "unknown";

/** Pola workspace id yang diizinkan (sama seperti lib/sync/queue.ts). */
const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9-]{1,128}$/;

/**
 * Tentukan status tampilan dari keadaan yang benar-benar diketahui.
 * `hasWorkspaceId` false → "unknown", apa pun status koneksinya: tanpa
 * workspace, label offline pun tidak jujur (belum ada pemanggil `enqueue`
 * di Gate 2, jadi "perubahan tersimpan di perangkat" belum terbukti).
 */
export function resolveSyncState(input: {
  isOnline: boolean;
  pendingCount: number;
  hasWorkspaceId: boolean;
}): SyncDisplayState {
  if (!input.hasWorkspaceId) return "unknown";
  if (!input.isOnline) return "offline";
  if (input.pendingCount > 0) return "pending";
  return "online";
}

/** Label status sinkron (selalu teks, tidak hanya warna — UX_SPEC §7). */
export function syncStatusLabel(
  state: SyncDisplayState,
  pendingCount: number,
): string {
  switch (state) {
    case "offline":
      return "Offline — perubahan tersimpan di perangkat";
    case "pending":
      return `${pendingCount} perubahan menunggu sinkron`;
    case "unknown":
      return "Status sinkron belum tersedia";
    case "online":
    default:
      return "Tersinkron";
  }
}

/**
 * Tulis flag workspace-terakhir (F-04): id workspace aktif yang diketahui
 * server-side, agar hook status bisa membaca antrean bila prop belum
 * tersedia. Flag kecil non-data (ADR 0010 §1) — BUKAN isi data/token/peran.
 * Mengembalikan false bila tidak bisa ditulis (mis. localStorage diblokir);
 * pemanggil tidak boleh mengarang status dari kegagalan ini.
 */
export function setLastWorkspaceId(workspaceId: string): boolean {
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) return false;
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(LAST_WORKSPACE_ID_KEY, workspaceId);
    return true;
  } catch {
    return false;
  }
}
