"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useSyncStatus } from "@/hooks/use-sync-status";
import { syncResolveConflict } from "@/lib/sync/actions";
import { syncStatusLabel } from "@/lib/sync/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { formatTanggal, formatJam } from "@/lib/utils";

export interface ConflictRow {
  id: string;
  entity: string;
  entityId: string;
  reason: string | null;
  clientPayload: Record<string, unknown>;
  serverSnapshot: Record<string, unknown> | null;
  createdAt: string;
}

/**
 * Halaman sinkronisasi: status jujur dari antrean IndexedDB (bukan
 * "Tersinkron" palsu) + daftar konflik + resolusi keep-server / keep-client
 * / merged. keep-client hanya mengubah field konten (server menegakkan).
 */
export function SyncPageClient({
  workspaceId,
  serverLastSyncedAt,
  serverConflictCount,
  conflicts,
}: {
  workspaceId: string;
  serverLastSyncedAt: string | null;
  serverConflictCount: number;
  conflicts: ConflictRow[];
}) {
  const router = useRouter();
  const { state, isOnline, pendingCount, conflictCount, lastError, syncing, lastSyncedAt, syncNow } =
    useSyncStatus(workspaceId);
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<ConflictRow | null>(null);
  const [mergedJson, setMergedJson] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resolve = (conflictId: string, resolution: "keep_server" | "keep_client" | "merged", mergedPayload?: Record<string, unknown>) => {
    setError(null);
    startTransition(async () => {
      const r = await syncResolveConflict(workspaceId, {
        conflict_id: conflictId,
        resolution,
        merged_payload: mergedPayload,
      });
      if (r.ok) {
        setMessage(`Konflik diselesaikan (${resolution}).`);
        setSelected(null);
        router.refresh();
      } else setError(r.error.message);
    });
  };

  const openMerged = (c: ConflictRow) => {
    setSelected(c);
    setMergedJson(JSON.stringify(c.clientPayload, null, 2));
  };

  const submitMerged = () => {
    if (!selected) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(mergedJson);
    } catch {
      setError("Gabungan harus berupa JSON objek yang valid.");
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setError("Gabungan harus berupa JSON objek.");
      return;
    }
    resolve(selected.id, "merged", parsed as Record<string, unknown>);
  };

  const displayConflicts = Math.max(conflictCount, serverConflictCount);
  const displayLastSynced = lastSyncedAt ?? serverLastSyncedAt;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Status sinkronisasi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            <span className="text-ink-muted">Status: </span>
            <span className="font-semibold text-navy">{syncStatusLabel(state, pendingCount, displayConflicts)}</span>
          </p>
          <p><span className="text-ink-muted">Koneksi: </span><span className="font-semibold text-navy">{isOnline ? "Online" : "Offline"}</span></p>
          <p>
            <span className="text-ink-muted">Perubahan menunggu di perangkat ini (IndexedDB): </span>
            <span className="font-semibold text-navy">{pendingCount}</span>
          </p>
          <p>
            <span className="text-ink-muted">Konflik terbuka: </span>
            <span className="font-semibold text-navy">{displayConflicts}</span>
          </p>
          <p>
            <span className="text-ink-muted">Terakhir tersinkron: </span>
            <span className="font-semibold text-navy">
              {displayLastSynced ? `${formatTanggal(displayLastSynced)} · ${formatJam(displayLastSynced)}` : "Belum pernah"}
            </span>
          </p>
          {lastError ? <p role="alert" className="text-danger">Sinkronisasi terakhir gagal. Coba lagi.</p> : null}
          <Button type="button" onClick={() => void syncNow()} disabled={syncing || !isOnline}>
            {syncing ? "Menyinkronkan…" : "Sinkronkan sekarang"}
          </Button>
          {!isOnline ? <p className="text-ink-muted">Offline — perubahan disimpan di perangkat dan akan dikirim saat online kembali.</p> : null}
        </CardContent>
      </Card>

      {message ? <p role="status" className="text-sm text-success">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Konflik sinkronisasi</CardTitle>
        </CardHeader>
        <CardContent>
          {conflicts.length === 0 ? (
            <p className="text-sm text-ink-muted">Tidak ada konflik terbuka. Bila ada perubahan yang bentrok dengan server, konflik muncul di sini untuk dipilih.</p>
          ) : (
            <ul className="space-y-4">
              {conflicts.map((c) => (
                <li key={c.id} className="rounded-lg border border-line p-4">
                  <p className="font-semibold text-navy">{c.entity} · {c.entityId}</p>
                  <p className="text-xs text-ink-muted">{formatTanggal(c.createdAt)} · {formatJam(c.createdAt)}{c.reason ? ` · ${c.reason}` : ""}</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-semibold text-ink-muted">VERSI PERANGKAT (client)</p>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-navy-50 p-2 text-xs">{JSON.stringify(c.clientPayload, null, 2)}</pre>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-ink-muted">VERSI SERVER</p>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-navy-50 p-2 text-xs">{c.serverSnapshot ? JSON.stringify(c.serverSnapshot, null, 2) : "— (data server sudah tidak ada)"}</pre>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => resolve(c.id, "keep_server")}>
                      Pakai versi server
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => resolve(c.id, "keep_client")}>
                      Pakai versi perangkat
                    </Button>
                    <Button type="button" size="sm" onClick={() => openMerged(c)}>
                      Gabungkan (merged)
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-ink-muted">
                    Pakai versi perangkat hanya mengubah field konten — status dan penugasan tidak
                    ikut berubah.
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Modal title="Gabungkan versi (merged)" open={selected !== null} onClose={() => setSelected(null)}>
        {selected ? (
          <div className="space-y-3 text-sm">
            <p className="text-ink-muted">
              Edit JSON gabungan dari versi perangkat dan server. Hanya field konten yang
              dipakai (judul, deskripsi, prioritas, tenggat, dsb).
            </p>
            <textarea
              value={mergedJson}
              onChange={(e) => setMergedJson(e.target.value)}
              rows={10}
              className="w-full rounded-md border border-input bg-surface p-2 font-mono text-xs"
              aria-label="JSON gabungan"
            />
            <div className="flex gap-2">
              <Button type="button" disabled={pending} onClick={submitMerged}>Simpan gabungan</Button>
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>Batal</Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
