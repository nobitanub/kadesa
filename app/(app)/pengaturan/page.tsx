import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getWorkspace, listMembers } from "@/modules/workspace/actions";
import { listWorkspaceModules } from "@/modules/platform/actions";
import { SettingsForms } from "@/components/settings/settings-forms";
import { hasCapability } from "@/lib/permissions/roles";

/** S18 — Pengaturan lengkap. */
export default async function SettingsPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const [ws, membersResult, modulesResult] = await Promise.all([
    getWorkspace(ctx.workspaceId),
    listMembers(ctx.workspaceId),
    listWorkspaceModules(ctx.workspaceId),
  ]);
  if (!ws.ok) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-bold text-navy">Pengaturan</h1>
        <p role="alert" className="text-sm text-danger">{ws.error.message}</p>
      </div>
    );
  }
  const members = membersResult.ok
    ? membersResult.data.filter((m) => m.status === "active")
    : [];
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Pengaturan</h1>
        <p className="text-sm text-ink-muted">Pengaturan workspace, keamanan, dan modul.</p>
      </header>
      <SettingsForms
        workspaceId={ctx.workspaceId}
        workspace={ws.data}
        members={members}
        modules={modulesResult.ok ? modulesResult.data : []}
        isOwner={ctx.role === "owner"}
        canManageWorkspace={hasCapability(ctx.role, "manageWorkspace")}
      />
    </div>
  );
}
