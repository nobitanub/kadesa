import Link from "next/link";
import { CalendarDays, ClipboardList, FolderKanban, AlarmClock } from "lucide-react";
import { SetupGuide } from "@/components/setup-guide";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import {
  getDashboardSummary,
  listMyWorkspaces,
} from "@/modules/workspace/actions";

/**
 * S04 — Dashboard / Beranda (SHELL KOSONG Gate 2).
 *
 * BUKAN halaman MVP lengkap (itu Gate 3). Shell ini hanya:
 *  - memuat ringkasan dari data lewat Server Action (tanpa angka karangan);
 *  - menampilkan empty state + panduan setup 3 langkah bila workspace
 *    masih kosong (G1-R16: produksi mulai kosong, tanpa mode demo);
 *  - menautkan KPI ke halaman terfilter (Gate 3).
 *
 * Rumus yang berlaku kelak (Gate 1 §1.4): "terlambat" = due_at < hari ini
 * (WIB); "tepat waktu" dari task_status_history. KPI 4 kolom mulai tablet
 * (md:grid-cols-4); tren desktop-only (hidden lg:block).
 *
 * Workspace aktif di-resolve dari sesi lewat `listMyWorkspaces()` (sumber
 * yang sama dengan layout — F-04) dan diteruskan ke `getDashboardSummary`
 * yang memfilter per workspace (F-06). Tiga keadaan dibedakan dengan
 * jujur (F-09): gagal memuat → error; belum ada workspace → empty state +
 * panduan setup; workspace kosong → KPI 0 + empty state.
 */
export default async function DashboardPage() {
  const today = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date());

  const header = (
    <header>
      <h1 className="text-2xl font-bold text-navy">Beranda</h1>
      <p className="text-sm text-ink-muted">{today} · Asia/Jakarta</p>
    </header>
  );

  // F-09 (QA Gate 2): gagal memuat data BUKAN workspace kosong — tampilkan
  // keadaan error yang jujur, jangan KPI 0.
  const errorView = (message: string) => (
    <div className="space-y-5">
      {header}
      <Card>
        <CardContent className="flex flex-col items-start gap-2 p-6">
          <h2 className="text-base font-semibold text-navy">
            Ringkasan belum bisa dimuat
          </h2>
          <p role="alert" className="text-sm text-ink-muted">
            {message} Angka ringkasan tidak ditampilkan karena datanya gagal
            dimuat — bukan karena workspace Anda kosong.
          </p>
          <Link
            href="/dashboard"
            className="mt-2 text-sm font-semibold text-action underline-offset-4 hover:underline"
          >
            Muat ulang halaman
          </Link>
        </CardContent>
      </Card>
    </div>
  );

  const wsResult = await listMyWorkspaces();
  if (!wsResult.ok) return errorView(wsResult.error.message);
  const activeWorkspace = wsResult.data[0];
  if (!activeWorkspace) {
    return (
      <div className="space-y-5">
        {header}
        <SetupGuide />
        <EmptyState
          title="Belum ada workspace"
          description="Anda belum tergabung di workspace mana pun. Buat workspace baru, atau terima undangan dari pemilik workspace."
          action={
            <Link
              href="/workspace/setup"
              className="mt-2 text-sm font-semibold text-action underline-offset-4 hover:underline"
            >
              Buat workspace
            </Link>
          }
        />
      </div>
    );
  }

  // Bila tabel domain belum ada, getDashboardSummary mengembalikan ok + 0 —
  // itu empty state, bukan error.
  const result = await getDashboardSummary(activeWorkspace.id);
  if (!result.ok) return errorView(result.error.message);

  const summary = result.data;

  const kpis = [
    {
      label: "Agenda hari ini",
      value: summary.agendaHariIni,
      href: "/agenda?filter=hari-ini",
      icon: CalendarDays,
    },
    {
      label: "Tugas aktif",
      value: summary.tugasAktif,
      href: "/tugas?filter=aktif",
      icon: ClipboardList,
    },
    {
      label: "Tugas terlambat",
      value: summary.tugasTerlambat,
      href: "/tugas?filter=terlambat",
      icon: AlarmClock,
    },
    {
      label: "Program berjalan",
      value: summary.programBerjalan,
      href: "/program?filter=berjalan",
      icon: FolderKanban,
    },
  ];

  const isEmpty =
    summary.agendaHariIni === 0 &&
    summary.tugasAktif === 0 &&
    summary.tugasTerlambat === 0 &&
    summary.programBerjalan === 0;

  return (
    <div className="space-y-5">
      {header}

      <section aria-label="Ringkasan" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((kpi) => (
          <Link key={kpi.label} href={kpi.href} className="block">
            <Card className="h-kpi-mobile transition-colors hover:border-action md:h-kpi-desktop">
              <CardContent className="flex h-full flex-col justify-center gap-1 p-4">
                <span className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <kpi.icon className="h-4 w-4" aria-hidden />
                  {kpi.label}
                </span>
                <span className="text-2xl font-bold leading-none text-navy">
                  {kpi.value}
                </span>
              </CardContent>
            </Card>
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
      ) : (
        <EmptyState
          title="Ringkasan kegiatan"
          description="Detail agenda, tugas, dan program tampil penuh di Gate 3. Angka di atas dihitung dari data workspace Anda."
        />
      )}

      {/* Tren aktivitas: desktop-only (UX_SPEC §5, Gate 1 §1.4 butir 10). */}
      <section aria-label="Tren aktivitas" className="hidden lg:block">
        <Card>
          <CardContent className="p-5">
            <h2 className="text-base font-semibold text-navy">
              Tren Perubahan Status Tugas &amp; Agenda
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Grafik tren 7 hari terakhir hadir di Gate 3, dihitung dari data
              workspace — bukan angka contoh.
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
