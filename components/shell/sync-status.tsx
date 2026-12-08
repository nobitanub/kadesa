"use client";

import { useState } from "react";
import Link from "next/link";
import { useSyncStatus } from "@/hooks/use-sync-status";
import { syncStatusLabel } from "@/lib/sync/status";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Indikator status sinkron (F1/F13): membaca antrean IndexedDB
 * (bukan klaim kosong). State conflict/error ditampilkan dengan teks.
 * Klik membuka panel kecil: tombol "Sinkronkan sekarang" + tautan
 * /sinkronisasi bila ada konflik + "Terakhir disinkronkan HH:MM".
 */
export function SyncStatus({ workspaceId }: { workspaceId?: string }) {
  const { state, pendingCount, conflictCount, syncing, lastSyncedAt, syncNow } =
    useSyncStatus(workspaceId);
  const [open, setOpen] = useState(false);
  const label = syncStatusLabel(state, pendingCount, conflictCount);
  const lastSyncText = lastSyncedAt
    ? new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      }).format(new Date(lastSyncedAt)) + " WIB"
    : "belum pernah";

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Status sinkron: ${label}`}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
          state === "online" && "bg-success/10 text-success",
          state === "pending" && "bg-warning/10 text-warning",
          (state === "offline" || state === "unknown") && "bg-navy-100 text-ink-muted",
          (state === "conflict" || state === "error") && "bg-danger/10 text-danger",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "h-2 w-2 rounded-full",
            state === "online" && "bg-success",
            state === "pending" && "bg-warning",
            (state === "offline" || state === "unknown") && "bg-ink-muted",
            (state === "conflict" || state === "error") && "bg-danger",
          )}
        />
        <span role="status" aria-live="polite">
          {label}
        </span>
      </button>
      {open ? (
        <span className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-line bg-surface p-4 text-left shadow-lg">
          <span className="block text-sm font-semibold text-navy">{label}</span>
          <span className="mt-1 block text-xs text-ink-muted">
            {pendingCount > 0
              ? `${pendingCount} perubahan menunggu sinkron.`
              : "Tidak ada perubahan menunggu sinkron di perangkat ini."}
            {conflictCount > 0 ? ` ${conflictCount} konflik perlu diputuskan.` : ""}
            {" Terakhir disinkronkan: "}
            {lastSyncText}.
          </span>
          <span className="mt-3 flex flex-col gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void syncNow()}
              disabled={syncing || !workspaceId}
            >
              {syncing ? "Menyinkronkan…" : "Sinkronkan sekarang"}
            </Button>
            {conflictCount > 0 ? (
              <Link
                href="/sinkronisasi"
                onClick={() => setOpen(false)}
                className="text-sm font-semibold text-action underline-offset-4 hover:underline"
              >
                Lihat {conflictCount} konflik →
              </Link>
            ) : (
              <Link
                href="/sinkronisasi"
                onClick={() => setOpen(false)}
                className="text-sm font-semibold text-action underline-offset-4 hover:underline"
              >
                Buka halaman sinkronisasi →
              </Link>
            )}
          </span>
        </span>
      ) : null}
    </span>
  );
}
