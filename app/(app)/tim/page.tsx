import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { listMembers, listInvitations } from "@/modules/workspace/actions";
import { TeamManager } from "@/components/team/team-manager";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { EmptyState } from "@/components/empty-state";
import { canManageMembers } from "@/lib/permissions/roles";

/** S14 — Tim + undangan nyata. */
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
  const [membersResult, invitationsResult] = await Promise.all([
    listMembers(ctx.workspaceId),
    listInvitations(ctx.workspaceId),
  ]);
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
        <p className="text-sm text-ink-muted">Anggota tim inti, peran, dan undangan.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <TeamManager
        workspaceId={ctx.workspaceId}
        members={membersResult.data}
        invitations={invitationsResult.ok ? invitationsResult.data : []}
        currentUserId={ctx.userId}
      />
    </div>
  );
}
