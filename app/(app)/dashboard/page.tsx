import Link from "next/link";
import { CalendarDays, ClipboardList, FolderKanban, AlarmClock, Trophy, FileText, Users, BarChart3, Bell, ScrollText, UserRound } from "lucide-react";
import { SetupGuide } from "@/components/setup-guide";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { DashboardCta } from "@/components/dashboard/dashboard-cta";
import { getDashboard } from "@/modules/candidate/report-actions";
import { getAppContext } from "@/lib/app/context";
import { DOCUMENT_CATEGORIES } from "@/lib/validations/document";
import { TASK_STATUS_LABELS, TASK_PRIORITY_LABELS } from "@/modules/candidate/types";
import { formatTanggal, formatJam } from "@/lib/utils";

/**
 * S04 — Dashboard / Beranda (data nyata, Gate 3 F8).
 * Semua angka dihitung server dari agregat (getDashboard) — tanpa angka
 * karangan. KPI 4 kolom mulai md (768px), tinggi dikunci 84px desktop /
 * 104px mobile, gradien GELAP (teks putih, kontras ≥4,5:1). Tren aktivitas
 * desktop-only (hidden lg:block). Tanpa persen gabungan; donut tengah =
 * angka jumlah; kesiapan = "X dari 4 tahap selesai".
 */

const DONUT_COLORS = ["#14213D", "#2563EB", "#0F766E", "#15803D", "#D97706", "#6D28D9"];

function Donut({ counts }: { counts: Record<string, number> }) {
  const total = DOCUMENT_CATEGORIES.reduce((s, c) => s + (counts[c] ?? 0), 0);
  const r = 52;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const segments = DOCUMENT_CATEGORIES.map((c, i) => {
    const v = counts[c] ?? 0;
    const frac = total > 0 ? v / total : 0;
    const seg = { color: DONUT_COLORS[i], dash: frac * circ, offset, value: v, label: c };
    offset += frac * circ;
    return seg;
  });
  return (
    <div className="flex items-center gap-4">
      <svg width="128" height="128" viewBox="0 0 128 128" role="img" aria-label={`Status dokumen: total ${total} dokumen`}>
        <circle cx="64" cy="64" r={r} fill="none" stroke="#E5EAF2" strokeWidth="16" />
        {segments.map((s) =>
          s.dash > 0 ? (
            <circle
              key={s.label}
              cx="64"
              cy="64"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth="16"
              strokeDasharray={`${s.dash} ${circ - s.dash}`}
              strokeDashoffset={-s.offset}
              transform="rotate(-90 64 64)"
            />
          ) : null,
        )}
        <text x="64" y="60" textAnchor="middle" fontSize="20" fontWeight="700" fill="#14213D">{total}</text>
        <text x="64" y="78" textAnchor="middle" fontSize="11" fill="#667085">Dokumen</text>
      </svg>
      <ul className="space-y-1 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: s.color }} />
            <span className="text-ink">{s.label}: {s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrendChart({ trend }: { trend: { date: string; count: number }[] }) {
  const max = Math.max(1, ...trend.map((t) => t.count));
  const total = trend.reduce((s, t) => s + t.count, 0);
  const busiest = trend.reduce((a, b) => (b.count > a.count ? b : a), trend[0]);
  const width = 560;
  const height = 120;
  const barW = width / trend.length - 12;
  return (
    <div>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Tren aktivitas 7 hari: total ${total} perubahan status`}>
        {trend.map((t, i) => {
          const h = Math.max(t.count > 0 ? 6 : 0, (t.count / max) * (height - 30));
          const x = i * (width / trend.length) + 6;
          return (
            <g key={t.date}>
              <rect x={x} y={height - 24 - h} width={barW} height={h} rx="4" fill="#2563EB" />
              <text x={x + barW / 2} y={height - 8} textAnchor="middle" fontSize="11" fill="#667085">
                {t.date.slice(5)}
              </text>
              {t.count > 0 ? (
                <text x={x + barW / 2} y={height - 30 - h} textAnchor="middle" fontSize="11" fontWeight="700" fill="#14213D">
                  {t.count}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <p className="mt-1 text-sm text-ink-muted">
        {total} perubahan status dalam 7 hari terakhir
        {total > 0 ? `, terbanyak pada ${formatTanggal(busiest.date)} (${busiest.count} perubahan).` : "."}
      </p>
      <table className="mt-3 w-full text-sm">
        <caption className="text-left font-semibold text-navy">Tabel pendamping tren aktivitas</caption>
        <thead>
          <tr className="text-left text-ink-muted"><th scope="col" className="py-1 pr-2">Tanggal</th><th scope="col" className="py-1">Perubahan</th></tr>
        </thead>
        <tbody>
          {trend.map((t) => (
            <tr key={t.date} className="border-t border-line">
              <td className="py-1 pr-2">{formatTanggal(t.date)}</td>
              <td className="py-1">{t.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function DashboardPage() {
  const ctx = await getAppContext();
  if (!ctx) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold text-navy">Beranda</h1>
        </header>
        <SetupGuide />
        <EmptyState
          title="Belum ada workspace"
          description="Anda belum tergabung di workspace mana pun. Buat workspace baru, atau minta pemilik workspace membuatkan akun anggota untuk Anda."
          action={<Link href="/workspace/setup" className="mt-2 text-sm font-semibold text-action underline-offset-4 hover:underline">Buat workspace</Link>}
        />
      </div>
    );
  }

  const now = new Date();
  const hourWib = Number(
    new Intl.DateTimeFormat("id-ID", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Jakarta" }).format(now),
  );
  const greeting =
    hourWib < 11 ? "Selamat pagi" : hourWib < 15 ? "Selamat siang" : hourWib < 19 ? "Selamat sore" : "Selamat malam";
  const today = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(now);

  const result = await getDashboard(ctx.workspaceId);
  if (!result.ok) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold text-navy">Beranda</h1>
          <p className="text-sm text-ink-muted">{today} · Asia/Jakarta</p>
        </header>
        <Card>
          <CardContent className="p-6">
            <h2 className="text-base font-semibold text-navy">Ringkasan belum bisa dimuat</h2>
            <p role="alert" className="mt-1 text-sm text-ink-muted">
              {result.error.message} Angka ringkasan tidak ditampilkan karena datanya gagal dimuat — bukan karena workspace Anda kosong.
            </p>
            <Link href="/dashboard" className="mt-2 inline-block text-sm font-semibold text-action underline-offset-4 hover:underline">
              Muat ulang halaman
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const d = result.data;
  const s = d.summary;
  const kpis = [
    { label: "Agenda hari ini", value: s.agendaHariIni, href: "/agenda?filter=hari-ini", icon: CalendarDays, gradient: "from-[#14213D] to-[#1D3257]" },
    { label: "Tugas aktif", value: s.tugasAktif, href: "/tugas?filter=aktif", icon: ClipboardList, gradient: "from-[#0B3D2E] to-[#0F766E]" },
    { label: "Tugas terlambat", value: s.tugasTerlambat, href: "/tugas?filter=terlambat", icon: AlarmClock, gradient: "from-[#7C2D12] to-[#B45309]" },
    { label: "Program berjalan", value: s.programBerjalan, href: "/program", icon: FolderKanban, gradient: "from-[#1E1B4B] to-[#4338CA]" },
  ];
  const attentionCount = d.attention.overdueTasks + d.attention.eventsWithoutOwnerToday + d.attention.tasksWithoutAssignee;
  const stages = [
    { label: "Program disusun", done: d.programs.length > 0 || s.programBerjalan > 0 },
    { label: "Agenda berjalan", done: d.nextEvents.length > 0 || s.agendaHariIni > 0 },
    { label: "Tugas diselesaikan", done: s.tasksDone > 0 },
    { label: "Dokumen tercatat", done: s.documentsTotal > 0 },
  ];
  const stagesDone = stages.filter((x) => x.done).length;
  const isEmpty = s.agendaHariIni === 0 && s.tugasAktif === 0 && s.tugasTerlambat === 0 && s.programBerjalan === 0 && s.documentsTotal === 0;
  const nextEvent = d.nextEvents[0];
  const recent = d.recentActivity;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">{greeting}, {ctx.workspaceName}</h1>
        <p className="text-sm text-ink-muted">{today} · Asia/Jakarta</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />

      <section aria-label="Ringkasan" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((kpi) => (
          <Link key={kpi.label} href={kpi.href} className="block">
            <div className={`flex h-kpi-mobile flex-col justify-center gap-1 rounded-xl bg-gradient-to-br p-4 text-white shadow-sm md:h-kpi-desktop ${kpi.gradient}`}>
              <span className="flex items-center gap-1.5 text-xs text-white/80">
                <kpi.icon className="h-4 w-4" aria-hidden />
                {kpi.label}
              </span>
              <span className="text-2xl font-bold leading-none">{kpi.value}</span>
            </div>
          </Link>
        ))}
      </section>

      {isEmpty ? (
        <>
          <SetupGuide />
          <EmptyState
            title="Belum ada kegiatan"
            description="Workspace Anda masih kosong. Ikuti panduan di atas untuk mulai: buat program pertama, jadwalkan agenda, lalu tambah tugas untuk tim."
          />
        </>
      ) : null}

      {attentionCount > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Perlu perhatian</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {d.attention.overdueTasks > 0 ? (
              <p><Link href="/tugas?filter=terlambat" className="font-semibold text-action underline-offset-4 hover:underline">{d.attention.overdueTasks} tugas terlambat</Link></p>
            ) : null}
            {d.attention.eventsWithoutOwnerToday > 0 ? (
              <p><Link href="/agenda?filter=hari-ini" className="font-semibold text-action underline-offset-4 hover:underline">{d.attention.eventsWithoutOwnerToday} agenda hari ini tanpa PIC</Link></p>
            ) : null}
            {d.attention.tasksWithoutAssignee > 0 ? (
              <p><Link href="/tugas?filter=aktif" className="font-semibold text-action underline-offset-4 hover:underline">{d.attention.tasksWithoutAssignee} tugas tanpa penanggung jawab</Link></p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="flex items-center justify-between gap-3 bg-navy p-5 text-white">
          {nextEvent ? (
            <div className="min-w-0">
              <p className="text-xs font-bold tracking-wide text-white/70">AGENDA TERDEKAT</p>
              <p className="mt-1 truncate text-lg font-bold">{nextEvent.title}</p>
              <p className="text-sm text-white/80">{formatTanggal(nextEvent.startsAt)} · {formatJam(nextEvent.startsAt)}</p>
            </div>
          ) : (
            <div className="min-w-0">
              <p className="text-xs font-bold tracking-wide text-white/70">AGENDA TERDEKAT</p>
              <p className="mt-1 text-lg font-bold">Belum ada agenda</p>
              <p className="text-sm text-white/80">Jadwalkan agenda pertama Anda.</p>
            </div>
          )}
          <Link href="/agenda" className="flex min-h-11 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-semibold hover:bg-white/20">
            {nextEvent ? "Lihat agenda →" : "Buat agenda"}
          </Link>
        </CardContent>
      </Card>

      <div className="grid grid-cols-6 gap-3 md:hidden" aria-label="Jalan pintas">
        {[
          { href: "/profil", label: "Profil", icon: UserRound },
          { href: "/dokumen", label: "Dokumen", icon: FileText },
          { href: "/agenda", label: "Agenda", icon: CalendarDays },
          { href: "/notifikasi", label: "Notifikasi", icon: Bell },
          { href: "/laporan", label: "Laporan", icon: BarChart3 },
          { href: "/visi-misi", label: "Visi-misi", icon: ScrollText },
        ].map((item) => (
          <Link key={item.href} href={item.href} className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border border-line bg-surface py-2 text-[11px] font-medium text-navy">
            <item.icon className="h-5 w-5" aria-hidden />
            {item.label}
          </Link>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Agenda Berikutnya</CardTitle>
          </CardHeader>
          <CardContent>
            {d.nextEvents.length === 0 ? (
              <p className="text-sm text-ink-muted">Belum ada agenda mendatang.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.nextEvents.map((e) => (
                  <li key={e.id}>
                    <Link href={`/agenda/${e.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
                      <span className="truncate text-navy">{e.title}</span>
                      <span className="shrink-0 text-ink-muted">{formatTanggal(e.startsAt)} · {formatJam(e.startsAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Task Prioritas</CardTitle>
          </CardHeader>
          <CardContent>
            {d.priorityTasks.length === 0 ? (
              <p className="text-sm text-ink-muted">Belum ada tugas aktif.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.priorityTasks.map((t) => (
                  <li key={t.id}>
                    <Link href={`/tugas/${t.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
                      <span className="truncate text-navy">{t.title}</span>
                      <span className="shrink-0 text-ink-muted">
                        {TASK_PRIORITY_LABELS[t.priority as keyof typeof TASK_PRIORITY_LABELS] ?? t.priority}
                        {t.dueAt ? ` · ${formatTanggal(t.dueAt)}` : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Progres Program</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {d.programs.length === 0 ? (
              <p className="text-sm text-ink-muted">Belum ada program.</p>
            ) : (
              d.programs.map((p) => (
                <div key={p.id}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <Link href={`/program/${p.id}`} className="truncate font-medium text-navy hover:underline">{p.title}</Link>
                    <span className="shrink-0 text-ink-muted">{p.taskDoneCount} dari {p.taskCount} tugas · {Math.round(p.progress * 100)}%</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-navy-100" role="progressbar" aria-valuenow={Math.round(p.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`Progres ${p.title}`}>
                    <div className="h-full bg-teal" style={{ width: `${Math.round(p.progress * 100)}%` }} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Kesiapan</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-semibold text-navy">{stagesDone} dari 4 tahap selesai</p>
            <ol className="mt-3 flex flex-wrap gap-2">
              {stages.map((st, i) => (
                <li key={st.label} className={`flex min-h-11 items-center gap-2 rounded-full border px-3 py-1 text-sm ${st.done ? "border-success/40 bg-success/10 text-success" : "border-line bg-surface text-ink-muted"}`}>
                  <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-navy-100 text-xs font-bold">{i + 1}</span>
                  {st.label} {st.done ? "· Selesai" : "· Belum"}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Status Dokumen</CardTitle>
          </CardHeader>
          <CardContent>
            <Donut counts={d.documentsByCategory} />
            <p className="mt-3 text-sm">
              <Link href="/dokumen" className="font-semibold text-action underline-offset-4 hover:underline">Lihat Semua →</Link>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Tim Saya</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="flex items-center gap-2 text-sm text-ink">
              <Users className="h-5 w-5 text-ink-muted" aria-hidden />
              {d.teamCount} anggota aktif
            </p>
            <p className="mt-3 text-sm">
              <Link href="/tim" className="font-semibold text-action underline-offset-4 hover:underline">Lihat Semua →</Link>
            </p>
          </CardContent>
        </Card>
      </div>

      <section aria-label="Tren aktivitas" className="hidden lg:block">
        <Card>
          <CardHeader>
            <CardTitle>Tren Aktivitas 7 Hari</CardTitle>
          </CardHeader>
          <CardContent>
            <TrendChart trend={d.trend7} />
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Aktivitas Terbaru</CardTitle>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada perubahan tercatat.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((a, i) => (
                <li key={a.id} className={i === 5 ? "hidden md:block" : ""}>
                  <Link href={`/tugas/${a.taskId}`} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
                    <span className="text-ink">
                      Tugas berubah menjadi {TASK_STATUS_LABELS[a.toStatus as keyof typeof TASK_STATUS_LABELS] ?? a.toStatus}
                    </span>
                    <span className="shrink-0 text-ink-muted">{formatTanggal(a.changedAt)} · {formatJam(a.changedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Informasi &amp; Pengumuman</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-ink-muted">Belum ada pengumuman.</p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex min-h-24 items-center justify-between gap-3 p-5">
          <div className="flex items-center gap-3">
            <Trophy className="h-7 w-7 shrink-0 text-warning" aria-hidden />
            <div>
              <p className="font-bold text-navy">Tetap Semangat!</p>
              <p className="text-sm text-ink-muted">
                {stagesDone} dari 4 tahap selesai · {s.tasksDone} dari {s.tasksTotal} tugas selesai. Lanjutkan agenda hari ini.
              </p>
            </div>
          </div>
          <DashboardCta />
        </CardContent>
      </Card>
    </div>
  );
}
