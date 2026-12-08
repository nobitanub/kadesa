import {
  clearLocalData,
  dbNameForWorkspace,
  loadQueue,
  saveQueue,
} from "./queue";
import {
  deleteMirrorRow,
  loadMirrorStore,
  loadSyncState,
  saveMirrorRow,
  saveSyncState,
} from "./local-db";
import { backoffDelayMs } from "./status";
import type { LocalMirrorRow, QueuedMutation } from "./types";

/**
 * SyncEngine (Gate 3, G3-R09/R11) — client sync push/pull, backoff,
 * penerapan pull, deteksi konflik, orphan-cleanup saat login (G3-R03).
 * Dipakai satu hook (`useSyncStatus` → `syncNow()`), bukan dipanggil
 * dari banyak tempat. Transport = Route Handlers (G2-R02); TIDAK ADA
 * Server Action batch sinkron. Payload Realtime TIDAK diterapkan mentah
 * — Realtime hanya pemicu pull ulang.
 */

export interface PushResultItem {
  op_id: string;
  status: "applied" | "conflicted" | "rejected";
  server_id?: string;
  server_version?: number;
  reason?: string;
  conflict_id?: string;
}

export interface PullChange {
  entity_type: string;
  entity_id: string;
  operation: "upsert" | "tombstone";
  data: Record<string, unknown> | null;
  version: number;
  updated_at: string;
}

const MAX_ATTEMPTS = 10;

export class SyncEngine {
  private running = false;

  constructor(private readonly workspaceId: string) {}

  /** Kirim outbox (batch ≤50 op) + tarik perubahan server. */
  async syncNow(): Promise<{ pushed: number; conflicts: number; pulled: number }> {
    if (this.running) return { pushed: 0, conflicts: 0, pulled: 0 };
    this.running = true;
    try {
      const pushed = await this.push();
      const pulled = await this.pull();
      return { ...pushed, pulled };
    } finally {
      this.running = false;
    }
  }

  async push(): Promise<{ pushed: number; conflicts: number }> {
    let queue = await loadQueue(this.workspaceId);
    let pushed = 0;
    let conflicts = 0;
    while (queue.length > 0) {
      const batch = queue.slice(0, 50);
      const ops = batch.map((item) => ({
        op_id: item.opId ?? item.id,
        entity_type: item.entity ?? kindToEntity(item.kind),
        entity_local_id: item.id,
        entity_server_id: item.entityServerId ?? undefined,
        operation: item.operation ?? "create",
        base_version: item.baseVersion ?? undefined,
        payload: item.payload,
        client_updated_at: item.createdAt,
      }));
      let response: Response;
      try {
        response = await fetch("/api/sync/push", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ops }),
        });
      } catch {
        await this.markFailed(batch);
        break;
      }
      if (!response.ok) {
        await this.markFailed(batch);
        break;
      }
      const body = (await response.json()) as {
        results: PushResultItem[];
        local_id_map: Record<string, string>;
      };
      const appliedIds = new Set<string>();
      for (const result of body.results ?? []) {
        const item = batch.find((b) => (b.opId ?? b.id) === result.op_id);
        if (!item) continue;
        if (result.status === "applied") {
          appliedIds.add(item.id);
          pushed += 1;
          if (result.server_id) {
            await this.applyAppliedToMirror(item, result.server_id, result.server_version ?? 1);
          }
        } else if (result.status === "conflicted") {
          conflicts += 1;
          await this.markMirrorConflicted(item, result.server_version ?? null);
        }
        // rejected → biarkan di antrean dengan status failed (tampil ke user).
      }
      queue = queue.filter((item) => !appliedIds.has(item.id));
      await saveQueue(this.workspaceId, queue);
      if (batch.length < 50) break;
    }
    return { pushed, conflicts };
  }

  async pull(): Promise<number> {
    const state = await loadSyncState(this.workspaceId);
    const params = new URLSearchParams();
    if (state?.watermark.updatedAt) params.set("since_updated_at", state.watermark.updatedAt);
    if (state?.watermark.id) params.set("since_id", state.watermark.id);
    params.set("limit", "200");
    let response: Response;
    try {
      response = await fetch(`/api/sync/pull?${params.toString()}`);
    } catch {
      return 0;
    }
    if (!response.ok) return 0;
    const body = (await response.json()) as {
      changes: PullChange[];
      watermark: { updated_at: string | null; id: string | null };
      has_more: boolean;
    };
    const queue = await loadQueue(this.workspaceId);
    const pendingLocalIds = new Set(queue.map((q) => q.id));
    const mirror = await loadMirrorStore(this.workspaceId);
    const mirrorById = new Map(mirror.map((m) => [m.id, m]));
    let applied = 0;
    for (const change of body.changes ?? []) {
      // JANGAN timpa baris lokal yang punya outbox pending (protokol §3).
      if (pendingLocalIds.has(change.entity_id)) continue;
      if (change.operation === "tombstone") {
        await deleteMirrorRow(this.workspaceId, change.entity_id);
        applied += 1;
        continue;
      }
      const row: LocalMirrorRow = {
        id: change.entity_id,
        entity: change.entity_type as LocalMirrorRow["entity"],
        data: change.data ?? {},
        syncStatus: "synced",
        serverVersion: change.version,
        localUpdatedAt: change.updated_at,
      };
      await saveMirrorRow(this.workspaceId, row);
      mirrorById.set(row.id, row);
      applied += 1;
    }
    await saveSyncState(this.workspaceId, {
      workspaceId: this.workspaceId,
      watermark: {
        updatedAt: body.watermark.updated_at ?? null,
        id: body.watermark.id ?? null,
      },
      lastSyncedAt: new Date().toISOString(),
    });
    return applied;
  }

  private async markFailed(batch: QueuedMutation[]): Promise<void> {
    const queue = await loadQueue(this.workspaceId);
    const next = queue.map((item) => {
      if (!batch.some((b) => b.id === item.id)) return item;
      const attempts = item.attempts + 1;
      return {
        ...item,
        attempts,
        status: (attempts >= MAX_ATTEMPTS ? "failed" : "queued") as QueuedMutation["status"],
      };
    });
    await saveQueue(this.workspaceId, next);
  }

  private async applyAppliedToMirror(
    item: QueuedMutation,
    serverId: string,
    serverVersion: number,
  ): Promise<void> {
    const row: LocalMirrorRow = {
      id: serverId,
      entity: (item.entity ?? kindToEntity(item.kind)) as LocalMirrorRow["entity"],
      data: { ...item.payload, id: serverId },
      syncStatus: "synced",
      serverVersion,
      localUpdatedAt: new Date().toISOString(),
    };
    await saveMirrorRow(this.workspaceId, row);
    // Hapus baris mirror lokal lama (bila create memakai local id).
    if (item.id !== serverId) {
      await deleteMirrorRow(this.workspaceId, item.id);
    }
  }

  private async markMirrorConflicted(
    item: QueuedMutation,
    serverVersion: number | null,
  ): Promise<void> {
    const id = item.entityServerId ?? item.id;
    const mirror = await loadMirrorStore(this.workspaceId);
    const existing = mirror.find((m) => m.id === id);
    if (!existing) return;
    await saveMirrorRow(this.workspaceId, {
      ...existing,
      syncStatus: "conflicted",
      serverVersion,
    });
  }
}

function kindToEntity(kind: QueuedMutation["kind"]): "task" | "event" | "program" {
  if (kind === "event.draft") return "event";
  if (kind === "program.draft") return "program";
  return "task";
}

/** Backoff antar percobaan push (dipakai hook; diekspos untuk tes). */
export function nextRetryDelayMs(attempt: number): number {
  return backoffDelayMs(attempt);
}

/**
 * Orphan-cleanup saat login (G3-R03, defense-in-depth): hapus database
 * IndexedDB `kadesa_local_<wsId>` untuk workspace yang BUKAN anggota
 * aktif pengguna saat ini, KECUALI yang punya outbox pending milik
 * pengguna saat ini (cek loadQueue dulu — jangan hapus antrean pengguna
 * yang sedang login). Salinan workspace aktif TIDAK PERNAH dihapus di sini.
 */
export async function cleanupOrphanLocalData(
  activeWorkspaceIds: string[],
  currentWorkspaceId: string,
): Promise<{ removed: string[]; kept: string[] }> {
  const removed: string[] = [];
  const kept: string[] = [];
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
    return { removed, kept };
  }
  const databases = await indexedDB.databases();
  const active = new Set(activeWorkspaceIds);
  for (const db of databases) {
    const name = db.name ?? "";
    if (!name.startsWith(dbNameForWorkspace(""))) continue;
    const wsId = name.slice(dbNameForWorkspace("").length);
    if (!wsId || active.has(wsId) || wsId === currentWorkspaceId) {
      kept.push(wsId);
      continue;
    }
    const queue = await loadQueue(wsId);
    if (queue.length > 0) {
      kept.push(wsId);
      continue;
    }
    await clearLocalData(wsId);
    removed.push(wsId);
  }
  return { removed, kept };
}
