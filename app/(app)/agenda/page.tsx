import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { listEvents } from "@/modules/candidate/event-actions";
import { listMembers } from "@/modules/workspace/actions";
import { listPrograms } from "@/modules/candidate/program-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { EventForm } from "@/components/agenda/event-form";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EVENT_STATUS_LABELS } from "@/modules/candidate/types";
import { formatTanggal, formatJam } from "@/lib/utils";
import { hasCapability } from "@/lib/permissions/roles";

type View = "daftar" | "bulan" | "minggu" | "hari";

function jakartaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function rangeFor(view: View, dateStr: string): { from: string; to: string } {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (view === "hari") {
    return { from: `${dateStr}T00:00:00+07:00`, to: `${dateStr}T23:59:59+07:00` };
  }
  if (view === "minggu") {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = (dt.getUTCDay() + 6) % 7; // Senin = 0
    const monday = new Date(dt.getTime() - dow * 86400000);
    const sunday = new Date(monday.getTime() + 6 * 86400000);
    const fmt = (x: Date) => x.toISOString().slice(0, 10);
    return { from: `${fmt(monday)}T00:00:00+07:00`, to: `${fmt(sunday)}T23:59:59+07:00` };
  }
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { from: `${first}T00:00:00+07:00`, to: `${last}T23:59:59+07:00` };
}

function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startDow = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: startDow }, () => null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** S09 daftar + S10 kalender (bulan/minggu/hari). Mobile default = daftar. */
export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; q?: string; view?: string; tanggal?: string; baru?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const filter = (sp.filter ?? "mendatang") as "hari-ini" | "mendatang" | "lalu" | "semua";
  const view = (sp.view ?? "daftar") as View;
  const dateStr = sp.tanggal ?? jakartaToday();
  const q = sp.q || undefined;
  const canWrite = hasCapability(ctx.role, "manageEvents") && ctx.hasEntitlement;
  const showForm = sp.baru === "1" && canWrite;

  const range = view === "daftar" ? null : rangeFor(view, dateStr);
  const result = await listEvents(ctx.workspaceId, {
    ...(range ? { from: range.from, to: range.to } : { filter }),
    ...(q ? { q } : {}),
    limit: 100,
  });
  const events = result.ok ? result.data : [];
  const membersResult = await listMembers(ctx.workspaceId).catch(() => null);
  const members = membersResult && membersResult.ok ? membersResult.data : [];
  const programsResult = await listPrograms(ctx.workspaceId, { limit: 50 }).catch(() => null);
  const programs = programsResult && programsResult.ok ? programsResult.data.map((p) => ({ id: p.id, title: p.title })) : [];

  const byDate = new Map<string, typeof events>();
  for (const e of events) {
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(e.starts_at));
    const arr = byDate.get(key) ?? [];
    arr.push(e);
    byDate.set(key, arr);
  }
  const [y, m] = dateStr.split("-").map(Number);
  const cells = view === "bulan" ? monthCells(y, m) : [];
  const monthName = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(Date.UTC(y, m - 1, 1)));

  const viewLink = (v: View) => {
    const params = new URLSearchParams();
    params.set("view", v);
    params.set("tanggal", dateStr);
    if (filter) params.set("filter", filter);
    return `/agenda?${params.toString()}`;
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Agenda</h1>
          <p className="text-sm text-ink-muted">
            {result.ok ? `${events.length} agenda` : "Daftar agenda."}
          </p>
        </div>
        {canWrite ? (
          <Button asChild>
            <Link href="/agenda?baru=1">Buat agenda</Link>
          </Button>
        ) : null}
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      {showForm ? (
        <Card>
          <CardContent className="p-5">
            <EventForm workspaceId={ctx.workspaceId} members={members} programs={programs} canWrite={canWrite} />
          </CardContent>
        </Card>
      ) : null}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Tampilan agenda">
        {(["daftar", "bulan", "minggu", "hari"] as View[]).map((v) => (
          <Link
            key={v}
            href={viewLink(v)}
            aria-current={view === v ? "true" : undefined}
            className={`flex min-h-11 items-center rounded-full border px-3 text-sm ${view === v ? "border-action bg-action/10 font-semibold text-action" : "border-line bg-surface text-ink-muted"}`}
          >
            {v === "daftar" ? "Daftar" : v === "bulan" ? "Bulan" : v === "minggu" ? "Minggu" : "Hari"}
          </Link>
        ))}
      </div>
      {view === "daftar" ? (
        <form method="get" className="flex flex-wrap gap-2" role="search">
          <Input name="q" defaultValue={q ?? ""} placeholder="Cari agenda…" aria-label="Cari agenda" className="w-56" />
          <select name="filter" defaultValue={filter} aria-label="Filter waktu" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            <option value="hari-ini">Hari ini</option>
            <option value="mendatang">Mendatang</option>
            <option value="lalu">Lalu</option>
            <option value="semua">Semua</option>
          </select>
          <Button type="submit" variant="outline">Terapkan</Button>
        </form>
      ) : (
        <form method="get" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="view" value={view} />
          <label htmlFor="tanggal" className="text-sm font-medium">Tanggal</label>
          <Input id="tanggal" type="date" name="tanggal" defaultValue={dateStr} className="w-44" />
          <Button type="submit" variant="outline" size="sm">Lihat</Button>
          <span className="text-sm text-ink-muted">{view === "bulan" ? monthName : formatTanggal(dateStr)}</span>
        </form>
      )}
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : events.length === 0 ? (
        <EmptyState
          title="Belum ada agenda"
          description="Jadwalkan agenda pertama Anda — musyawarah, kunjungan lapangan, atau rapat tim."
          action={canWrite ? <Button asChild><Link href="/agenda?baru=1">Buat agenda</Link></Button> : undefined}
        />
      ) : view === "bulan" ? (
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-ink-muted" role="row">
              {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((cell, i) => {
                const dayEvents = cell ? (byDate.get(cell) ?? []) : [];
                const isToday = cell === jakartaToday();
                return (
                  <Link
                    key={i}
                    href={cell ? `/agenda?view=hari&tanggal=${cell}` : "#"}
                    aria-label={cell ? `${formatTanggal(cell)}: ${dayEvents.length} agenda` : "Kosong"}
                    className={`flex min-h-11 flex-col items-center justify-start rounded-lg border p-1 text-xs ${isToday ? "border-action bg-action text-white" : "border-line bg-surface text-navy"}`}
                  >
                    <span className="font-semibold">{cell ? Number(cell.slice(8, 10)) : ""}</span>
                    {dayEvents.length > 0 ? (
                      <span aria-hidden className={`mt-1 h-2 w-2 rounded-full ${isToday ? "bg-white" : "bg-action"}`} />
                    ) : null}
                  </Link>
                );
              })}
            </div>
            <p className="mt-3 text-sm text-ink-muted">Ketuk tanggal untuk melihat agenda hari itu.</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {events.map((e) => (
            <li key={e.id}>
              <Link href={`/agenda/${e.id}`} className="block">
                <Card className="transition-colors hover:border-action">
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-navy">{e.title}</p>
                      <p className="text-sm text-ink-muted">
                        {formatTanggal(e.starts_at)} · {formatJam(e.starts_at)}–{formatJam(e.ends_at)}
                        {e.location_text ? ` · ${e.location_text}` : ""}
                      </p>
                    </div>
                    <Badge variant={e.status === "cancelled" ? "secondary" : e.status === "completed" ? "success" : "outline"}>
                      {EVENT_STATUS_LABELS[e.status as keyof typeof EVENT_STATUS_LABELS] ?? e.status}
                    </Badge>
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
