import Link from "next/link";
import { Bell } from "lucide-react";
import { SyncStatus } from "./sync-status";
import { SearchBar } from "./search-bar";
import { LogoutButton } from "@/components/auth/logout-button";
import { inisial } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { getUnreadNotificationCount } from "@/modules/platform/actions";

/**
 * Topbar (F1): nama workspace, pencarian tengah, indikator sinkron,
 * lonceng aktif (badge = jumlah BELUM DIBACA, G1-R13 — tanpa angka
 * karangan: bila gagal muat, badge disembunyikan), avatar inisial (G1-R03).
 */
export async function Topbar({
  userEmail,
  workspaceName = "Workspace",
  workspaceId,
}: {
  userEmail: string;
  workspaceName?: string;
  workspaceId?: string;
}) {
  let unread: number | null = null;
  if (workspaceId) {
    const r = await getUnreadNotificationCount(workspaceId).catch(() => null);
    if (r && r.ok) unread = r.data.unread;
  }
  return (
    <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-surface px-4 md:px-6">
      <Link href="/workspace/select" className="min-w-0 shrink-0">
        <span className="block truncate text-base font-bold text-navy">
          {workspaceName}
        </span>
        <span className="block text-xs text-ink-muted">Kadesa</span>
      </Link>
      <SearchBar workspaceId={workspaceId} />
      <div className="flex shrink-0 items-center gap-2">
        <SyncStatus workspaceId={workspaceId} />
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label={unread === null ? "Notifikasi" : `Notifikasi, ${unread} belum dibaca`}
          title="Notifikasi"
        >
          <Link href="/notifikasi" className="relative">
            <Bell className="h-5 w-5" aria-hidden />
            {unread !== null && unread > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </Link>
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
