import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getAuditLogs } from "@/modules/platform/actions";
import { AuditLogList } from "@/components/settings/audit-log-list";

/** S19 — Audit log: read-only, Owner/Admin/Auditor. Filter actor/aksi/objek/rentang tanggal. */
export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ actor?: string; action?: string; object?: string; from?: string; to?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const result = await getAuditLogs(ctx.workspaceId, {
    actor: sp.actor || undefined,
    action: sp.action || undefined,
    from: sp.from || undefined,
    to: sp.to || undefined,
  });
  // Filter objek (entityId) dilakukan client-side: backend tidak menyediakan filter ini.
  const logs = result.ok && sp.object ? result.data.filter((l) => (l.entityId ?? "").includes(sp.object!)) : result.ok ? result.data : [];
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Audit Log</h1>
        <p className="text-sm text-ink-muted">Riwayat tindakan di workspace (hanya baca).</p>
      </header>
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4">
        <label className="space-y-1.5 text-sm">
          <span className="block text-ink-muted">Aktor (user ID)</span>
          <input name="actor" defaultValue={sp.actor ?? ""} className="h-11 rounded-md border border-input px-3" placeholder="UUID aktor" />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="block text-ink-muted">Aksi</span>
          <input name="action" defaultValue={sp.action ?? ""} className="h-11 rounded-md border border-input px-3" placeholder="mis. task_status_changed" />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="block text-ink-muted">Objek (ID)</span>
          <input name="object" defaultValue={sp.object ?? ""} className="h-11 rounded-md border border-input px-3" placeholder="ID objek" />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="block text-ink-muted">Dari tanggal</span>
          <input type="date" name="from" defaultValue={sp.from ?? ""} className="h-11 rounded-md border border-input px-3" />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="block text-ink-muted">Sampai tanggal</span>
          <input type="date" name="to" defaultValue={sp.to ?? ""} className="h-11 rounded-md border border-input px-3" />
        </label>
        <button type="submit" className="h-11 rounded-md bg-navy px-4 text-sm font-semibold text-white">Filter</button>
        <a href="/pengaturan/audit-log" className="flex h-11 items-center rounded-md border border-input px-4 text-sm">Reset</a>
      </form>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : (
        <AuditLogList logs={logs} />
      )}
    </div>
  );
}
