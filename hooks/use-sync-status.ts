"use client";

import { useCallback, useEffect, useState } from "react";
import { getLastWorkspaceId, loadQueue } from "@/lib/sync/queue";
import { SyncEngine } from "@/lib/sync/engine";
import { getSyncState } from "@/lib/sync/actions";
import {
  resolveSyncState,
  setLastWorkspaceId,
  type SyncDisplayState,
} from "@/lib/sync/status";

/**
 * Hook status sinkron (Gate 3).
 *  - online/offline dari `navigator.onLine` + event browser;
 *  - pending = jumlah antrean IndexedDB workspace;
 *  - konflik = jumlah konflik terbuka server (getSyncState);
 *  - `syncNow()` = SyncEngine (push ≤50 op + pull watermark) — dipanggil
 *    manual dari UI dan otomatis saat online kembali.
 * `workspaceId` disuplai dari context/session (server layout → prop);
 * bila belum ada, dipakai flag workspace-terakhir (bukan dari payload).
 * Tanpa workspace id (prop maupun flag), status = "unknown" — antrean
 * tidak bisa dibaca, jadi pendingCount = 0 di sini BUKAN bukti antrean
 * kosong (F-04). Tulis flag saat workspace aktif diketahui lewat prop.
 */
export function useSyncStatus(workspaceId?: string) {
  const [isOnline, setIsOnline] = useState<boolean>(
    () => typeof navigator === "undefined" || navigator.onLine,
  );
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [conflictCount, setConflictCount] = useState<number>(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsOnline(navigator.onLine);
    if (workspaceId) setLastWorkspaceId(workspaceId);
    const wsId = workspaceId ?? getLastWorkspaceId();
    if (!wsId) {
      setPendingCount(0);
      setConflictCount(0);
      return;
    }
    const queue = await loadQueue(wsId);
    setPendingCount(queue.length);
    const state = await getSyncState(wsId);
    if (state.ok) {
      setConflictCount(state.data.conflictCount);
      setLastSyncedAt(state.data.lastSyncedAt);
    }
  }, [workspaceId]);

  const syncNow = useCallback(async () => {
    const wsId = workspaceId ?? getLastWorkspaceId();
    if (!wsId || !navigator.onLine) return;
    setSyncing(true);
    setLastError(null);
    try {
      const engine = new SyncEngine(wsId);
      await engine.syncNow();
      await refresh();
    } catch {
      setLastError("sync_failed");
    } finally {
      setSyncing(false);
    }
  }, [workspaceId, refresh]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await refresh();
    };
    void run();
    const onNetChange = () => {
      void refresh();
      if (navigator.onLine) void syncNow();
    };
    window.addEventListener("online", onNetChange);
    window.addEventListener("offline", onNetChange);
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onNetChange);
      window.removeEventListener("offline", onNetChange);
      window.clearInterval(timer);
    };
  }, [refresh, syncNow]);

  const hasWorkspaceId = Boolean(workspaceId ?? getLastWorkspaceId());
  const state: SyncDisplayState = resolveSyncState({
    isOnline,
    pendingCount,
    hasWorkspaceId,
    conflictCount,
    lastError,
  });

  return {
    state,
    isOnline,
    pendingCount,
    conflictCount,
    lastError,
    syncing,
    lastSyncedAt,
    hasWorkspaceId,
    syncNow,
  };
}
