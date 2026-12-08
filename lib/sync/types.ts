/**
 * Fondasi sinkron offline-first (G1-R18, amandemen ADR 0003).
 *
 * Prinsip:
 *  - Supabase PostgreSQL = sumber kebenaran; penyimpanan lokal = salinan
 *    kerja / antrean draf di perangkat, BUKAN pengganti autentikasi/peran.
 *  - `workspace_id`/role/actor TIDAK PERNAH berasal dari antrean lokal —
 *    selalu di-resolve server-side dari sesi saat sinkronisasi.
 *  - Hanya draf berisiko rendah yang boleh antre offline (A5 T-11):
 *    draf tugas/agenda/program. Kontak/nama warga TIDAK BOLEH offline;
 *    dokumen privat memakai `cache: 'no-store'`.
 *  - Sinkron penuh (arah naik/turun, resolusi konflik, `synced_at`) adalah
 *    pekerjaan Gate 3 — di sini hanya fondasi: tipe + antrean lokal +
 *    indikator status di UI.
 */

export type SyncState =
  | "online" // terhubung, antrean kosong
  | "offline" // tidak ada koneksi
  | "pending" // ada item antrean menunggu sinkron
  | "syncing" // sedang mengirim antrean
  | "error"; // sinkron terakhir gagal

/** Jenis mutasi yang BOLEH antre offline (draf berisiko rendah saja). */
export type QueuedMutationKind =
  | "task.draft"
  | "event.draft"
  | "program.draft";

export interface QueuedMutation {
  /** id unik lokal (crypto.randomUUID), BUKAN id server. */
  id: string;
  kind: QueuedMutationKind;
  /** Payload draf — tanpa workspace_id/role/actor (diisi server). */
  payload: Record<string, unknown>;
  createdAt: string; // ISO
  attempts: number;
  /** Amplop op lengkap (Gate 3, protokol §2) — opsional supaya antrean lama tetap terbaca. */
  opId?: string;
  entity?: "task" | "event" | "program";
  entityServerId?: string | null;
  operation?: "create" | "update" | "change_status" | "cancel" | "archive";
  baseVersion?: number | null;
  status?: "queued" | "sending" | "failed";
}

/** Baris mirror lokal (protokol §1): salinan baris server + status lokal. */
export interface LocalMirrorRow {
  id: string;
  entity: "task" | "event" | "program";
  data: Record<string, unknown>;
  syncStatus: "synced" | "pending" | "conflicted" | "error";
  serverVersion: number | null;
  localUpdatedAt: string;
}

/** State sinkron per workspace (watermark pull). */
export interface SyncStateRow {
  workspaceId: string;
  watermark: { updatedAt: string | null; id: string | null };
  lastSyncedAt: string | null;
}

/** Tampilan konflik (untuk UI /sinkronisasi). */
export interface SyncConflictView {
  id: string;
  entity: string;
  entityId: string;
  reason: string | null;
  clientPayload: Record<string, unknown>;
  serverSnapshot: Record<string, unknown> | null;
  createdAt: string;
}

/**
 * Flag kecil non-data (ADR 0010 §1): id workspace terakhir yang dibuka,
 * untuk memilih workspace saat buka. localStorage HANYA untuk flag ini —
 * tidak pernah untuk isi data, token, atau peran.
 */
export const LAST_WORKSPACE_ID_KEY = "kadesa:last-workspace-id";
export const SYNC_STATE_KEY = "kadesa.syncState.v1";
