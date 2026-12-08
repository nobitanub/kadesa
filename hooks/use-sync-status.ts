"use client";

import { useEffect, useState } from "react";
import { getLastWorkspaceId, loadQueue } from "@/lib/sync/queue";
import {
  resolveSyncState,
  setLastWorkspaceId,
  type SyncDisplayState,
} from "@/lib/sync/status";

/**
 * Hook fondasi status sinkron (UI saja di Gate 2).
 *  - online/offline dari `navigator.onLine` + event browser;
 *  - pending bila antrean IndexedDB workspace tidak kosong.
 * `workspaceId` disuplai dari context/session (server layout → prop);
 * bila belum ada, dipakai flag workspace-terakhir (bukan dari payload).
 * Tanpa workspace id (prop maupun flag), status = "unknown" — antrean
 * tidak bisa dibaca, jadi pendingCount = 0 di sini BUKAN bukti antrean
 * kosong (F-04). Tulis flag saat workspace aktif diketahui lewat prop.
 * Pengiriman antrean sesungguhnya + resolusi konflik = Gate 3.
 */
export function useSyncStatus(workspaceId?: string) {
  const [isOnline, setIsOnline] = useState<boolean>(
    () => typeof navigator === "undefined" || navigator.onLine,
  );
  const [pendingCount, setPendingCount] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      setIsOnline(navigator.onLine);
      if (workspaceId) setLastWorkspaceId(workspaceId);
      const wsId = workspaceId ?? getLastWorkspaceId();
      const count = wsId ? (await loadQueue(wsId)).length : 0;
      if (!cancelled) setPendingCount(count);
    };
    void refresh();
    const onNetChange = () => void refresh();
    window.addEventListener("online", onNetChange);
    window.addEventListener("offline", onNetChange);
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onNetChange);
      window.removeEventListener("offline", onNetChange);
      window.clearInterval(timer);
    };
  }, [workspaceId]);

  const hasWorkspaceId = Boolean(workspaceId ?? getLastWorkspaceId());
  const state: SyncDisplayState = resolveSyncState({
    isOnline,
    pendingCount,
    hasWorkspaceId,
  });

  return { state, isOnline, pendingCount, hasWorkspaceId };
}
