import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getOperationalSummary } from "@/modules/candidate/report-actions";
import { REPORT_DEFAULT_RANGE_DAYS } from "@/modules/candidate/report-constants";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { ReportExport } from "@/components/reports/report-export";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DOCUMENT_CATEGORIES } from "@/lib/validations/document";

/** S16 — Laporan agregat (preset default 30 hari, G3-R15) + grafik batang + tabel pendamping + export. */
export default async function LaporanPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const rangeDays = sp.range === "7" ? 7 : sp.range === "90" ? 90 : REPORT_DEFAULT_RANGE_DAYS;
  const result = await getOperationalSummary(ctx.workspaceId, rangeDays);
  // Member tidak boleh export; Coordinator hanya scope 'own' (server menegakkan).
  const canExport = ctx.role !== "member";
  const exportScope = ctx.role === "coordinator" ? "own" : "workspace";

  const bars = result.ok
    ? [
        { label: "Tugas", value: result.data.tasksTotal },
        { label: "Tugas selesai", value: result.data.tasksDone },
        { label: "Tugas terlambat", value: result.data.tasksOverdue },
        { label: "Agenda", value: result.data.eventsTotal },
        { label: "Program berjalan", value: result.data.programsActive },
        { label: "Dokumen", value: result.data.documentsTotal },
      ]
    : [];
  const maxBar = Math.max(1, ...bars.map((b) => b.value));

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Laporan</h1>
        <p className="text-sm text-ink-muted">Ringkasan aktivitas agregat dari data workspace.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <div className="flex flex-wrap gap-2" aria-label="Rentang laporan">
        {[
          { days: 7, label: "7 hari terakhir" },
          { days: 30, label: "30 hari terakhir" },
          { days: 90, label: "90 hari terakhir" },
        ].map((r) => (
          <Button key={r.days} asChild variant={rangeDays === r.days ? "default" : "outline"} size="sm">
            <a href={`/laporan?range=${r.days}`}>{r.label}</a>
          </Button>
        ))}
      </div>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Ringkasan {rangeDays} hari terakhir</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-ink">{result.data.summaryText}</p>
              <div className="mt-4 space-y-2" role="img" aria-label={`Grafik batang: ${bars.map((b) => `${b.label} ${b.value}`).join(", ")}`}>
                {bars.map((b) => (
                  <div key={b.label} className="flex items-center gap-3 text-sm">
                    <span className="w-32 shrink-0 text-ink-muted">{b.label}</span>
                    <div className="h-4 flex-1 overflow-hidden rounded bg-navy-100">
                      <div className="h-full bg-action" style={{ width: `${Math.round((b.value / maxBar) * 100)}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-right font-semibold text-navy">{b.value}</span>
                  </div>
                ))}
              </div>
              <table className="mt-4 w-full text-sm">
                <caption className="text-left font-semibold text-navy">Tabel pendamping grafik</caption>
                <thead>
                  <tr className="text-left text-ink-muted"><th scope="col" className="py-1 pr-2">Metrik</th><th scope="col" className="py-1">Jumlah</th></tr>
                </thead>
                <tbody>
                  {bars.map((b) => (
                    <tr key={b.label} className="border-t border-line">
                      <td className="py-1 pr-2">{b.label}</td>
                      <td className="py-1">{b.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3 className="mt-5 font-semibold text-navy">Dokumen per kategori</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {DOCUMENT_CATEGORIES.map((c) => (
                  <li key={c} className="flex justify-between gap-3">
                    <span className="text-ink">{c}</span>
                    <span className="font-semibold text-navy">{result.data.documentsByCategory[c] ?? 0}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Export laporan</CardTitle>
            </CardHeader>
            <CardContent>
              <ReportExport workspaceId={ctx.workspaceId} rangeDays={rangeDays} canExport={canExport} scope={exportScope} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
