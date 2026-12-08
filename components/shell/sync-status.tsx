"use client";

import { useSyncStatus } from "@/hooks/use-sync-status";
import { syncStatusLabel } from "@/lib/sync/status";
import { cn } from "@/lib/utils";

/**
 * Indikator status sinkron (fondasi offline-first, G1-R18).
 *  - online: "Tersinkron" (hijau)
 *  - pending: "N antrean menunggu sinkron" (kuning)
 *  - offline: "Offline — perubahan tersimpan di perangkat" (abu-abu)
 *  - unknown: "Status sinkron belum tersedia" (abu-abu) — workspace belum
 *    dipilih/belum ada, jadi antrean tidak bisa dibaca; TIDAK diklaim
 *    "Tersinkron" (F-04, QA Gate 2).
 * Status TIDAK dikodekan hanya dengan warna (UX_SPEC §7): selalu ada teks.
 * Pengiriman antrean sesungguhnya = Gate 3.
 */
export function SyncStatus({
  workspaceId,
}: {
  workspaceId?: string;
}) {
  const { state, pendingCount } = useSyncStatus(workspaceId);

  const label = syncStatusLabel(state, pendingCount);

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        state === "online" && "bg-success/10 text-success",
        state === "pending" && "bg-warning/10 text-warning",
        (state === "offline" || state === "unknown") &&
          "bg-navy-100 text-ink-muted",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-2 w-2 rounded-full",
          state === "online" && "bg-success",
          state === "pending" && "bg-warning",
          (state === "offline" || state === "unknown") && "bg-ink-muted",
        )}
      />
      {label}
    </span>
  );
}
