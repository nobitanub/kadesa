import { formatTanggal, formatJam } from "@/lib/utils";

export interface AuditLogRow {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
}

/** S19 — Daftar audit log, hanya baca. */
export function AuditLogList({ logs }: { logs: AuditLogRow[] }) {
  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-surface p-6">
        <p className="font-semibold text-navy">Belum ada entri audit log</p>
        <p className="text-sm text-ink-muted">Tindakan di workspace akan tercatat di sini.</p>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-ink-muted">
            <th scope="col" className="px-4 py-3">Waktu</th>
            <th scope="col" className="px-4 py-3">Aktor</th>
            <th scope="col" className="px-4 py-3">Aksi</th>
            <th scope="col" className="px-4 py-3">Objek</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id} className="border-b border-line last:border-0">
              <td className="px-4 py-3 whitespace-nowrap">{formatTanggal(l.createdAt)} · {formatJam(l.createdAt)}</td>
              <td className="max-w-40 truncate px-4 py-3 font-mono text-xs">{l.actorUserId ?? "—"}</td>
              <td className="px-4 py-3">{l.action}</td>
              <td className="px-4 py-3">{l.entityType} · <span className="font-mono text-xs">{l.entityId}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
