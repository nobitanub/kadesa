import Link from "next/link";
import { Bell } from "lucide-react";
import { SyncStatus } from "./sync-status";
import { LogoutButton } from "@/components/auth/logout-button";
import { inisial } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Topbar: nama workspace, indikator sinkron, lonceng, avatar inisial.
 * Badge lonceng = jumlah BELUM DIBACA (read_at IS NULL, G1-R13) —
 * di Gate 2 badge belum dihitung (notifikasi penuh = Gate 3), jadi
 * lonceng menaut ke halaman Laporan? Tidak — lonceng nonaktif sementara
 * dan berlabel jelas, bukan angka karangan.
 * Avatar SELALU inisial (G1-R03).
 */
export function Topbar({
  userEmail,
  workspaceName = "Workspace",
  workspaceId,
}: {
  userEmail: string;
  workspaceName?: string;
  workspaceId?: string;
}) {
  return (
    <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4 md:px-6">
      <Link href="/workspace/select" className="min-w-0">
        <span className="block truncate text-base font-bold text-navy">
          {workspaceName}
        </span>
        <span className="block text-xs text-ink-muted">Kadesa</span>
      </Link>
      <div className="flex items-center gap-2">
        <SyncStatus workspaceId={workspaceId} />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Notifikasi (segera hadir di Gate 3)"
          title="Notifikasi — segera hadir di Gate 3"
        >
          <Bell className="h-5 w-5" aria-hidden />
        </Button>
        <span
          aria-label={`Akun ${userEmail}`}
          title={userEmail}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-navy text-xs font-bold text-white"
        >
          {inisial(userEmail.split("@")[0].replace(/[._-]+/g, " "))}
        </span>
        <LogoutButton workspaceId={workspaceId} />
      </div>
    </header>
  );
}
