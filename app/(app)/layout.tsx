import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/lib/auth/session";
import { listMyWorkspaces } from "@/modules/workspace/actions";

/**
 * Layout area aplikasi (butuh login).
 * Sesi dicek server-side di sini; middleware juga menjaga rute ini.
 * Auth cookie-based SSR — token TIDAK PERNAH di localStorage (A5 T-7).
 *
 * Workspace aktif (F-04, QA Gate 2) di-resolve server-side dari sesi
 * lewat `listMyWorkspaces()` — BUKAN dari payload client (ADR 0003) —
 * lalu diteruskan ke `AppShell`/`SyncStatus` agar indikator sinkron
 * membaca antrean IndexedDB workspace yang benar. Flag
 * `kadesa:last-workspace-id` ditulis client-side oleh hook status saat
 * workspace aktif ini diketahui.
 *
 * Batasan Gate 2 (jujur): belum ada pilihan workspace aktif yang
 * tersimpan — workspace aktif = keanggotaan pertama pengguna. Bila
 * pengguna anggota di beberapa workspace, pilihan eksplisit + penyimpanan
 * server-side adalah pekerjaan Gate 3. Bila daftar gagal dimuat atau
 * pengguna belum punya workspace, `workspaceId` dibiarkan kosong dan
 * indikator sinkron menampilkan "Status sinkron belum tersedia"
 * (bukan "Tersinkron").
 */
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser().catch(() => null);
  if (!user) redirect("/login");

  const wsResult = await listMyWorkspaces().catch(() => null);
  const activeWorkspace =
    wsResult && wsResult.ok ? wsResult.data[0] : undefined;

  return (
    <AppShell
      userEmail={user.email ?? ""}
      workspaceId={activeWorkspace?.id}
      workspaceName={activeWorkspace?.name}
    >
      {children}
    </AppShell>
  );
}
