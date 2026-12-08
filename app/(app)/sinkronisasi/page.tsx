import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getSyncState, getSyncConflicts } from "@/lib/sync/actions";
import { SyncPageClient } from "@/components/sync/sync-page-client";

/** S — Sinkronisasi: status jujur + resolusi konflik. */
export default async function SinkronisasiPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const [state, conflicts] = await Promise.all([
    getSyncState(ctx.workspaceId),
    getSyncConflicts(ctx.workspaceId),
  ]);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Sinkronisasi</h1>
        <p className="text-sm text-ink-muted">
          Perubahan offline disimpan di perangkat ini dan dikirim saat online. Status di bawah
          dibaca dari antrean perangkat — bukan klaim tersinkron palsu.
        </p>
      </header>
      {!state.ok ? (
        <p role="alert" className="text-sm text-danger">{state.error.message}</p>
      ) : (
        <SyncPageClient
          workspaceId={ctx.workspaceId}
          serverLastSyncedAt={state.data.lastSyncedAt}
          serverConflictCount={state.data.conflictCount}
          conflicts={conflicts.ok ? conflicts.data : []}
        />
      )}
    </div>
  );
}
