import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { listMembers } from "@/modules/workspace/actions";
import { TeamManager } from "@/components/team/team-manager";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { EmptyState } from "@/components/empty-state";
import { canManageMembers } from "@/lib/permissions/roles";

/** S14 — Tim: tambah anggota langsung (tanpa undangan email). */
export default async function TimPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  if (!canManageMembers(ctx.role)) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold text-navy">Tim</h1>
        </header>
        <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
        <EmptyState
          title="Daftar tim hanya untuk Pemilik/Admin"
          description="Peran Anda tidak memiliki hak mengelola anggota. Hubungi pemilik workspace bila perlu mengubah keanggotaan."
        />
      </div>
    );
  }
  const membersResult = await listMembers(ctx.workspaceId);
  if (!membersResult.ok) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold text-navy">Tim</h1>
        </header>
        <p role="alert" className="text-sm text-danger">{membersResult.error.message}</p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Tim</h1>
        <p className="text-sm text-ink-muted">Anggota tim inti dan perannya. Tambah anggota langsung, tanpa email.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <TeamManager
        workspaceId={ctx.workspaceId}
        members={membersResult.data}
        currentUserId={ctx.userId}
        currentRole={ctx.role}
      />
    </div>
  );
}
