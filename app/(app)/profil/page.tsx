import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getCandidateProfile } from "@/modules/candidate/profile-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { ProfileForm } from "@/components/candidate/profile-form";
import { SetupProgress } from "@/components/candidate/setup-progress";
import { hasCapability } from "@/lib/permissions/roles";

/** S05 — Profil Calon. */
export default async function ProfilPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const result = await getCandidateProfile(ctx.workspaceId);
  if (!result.ok) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold text-navy">Profil Calon</h1>
        </header>
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      </div>
    );
  }
  const canEdit = hasCapability(ctx.role, "manageDocuments") && ["owner", "admin", "editor"].includes(ctx.role);
  const canPublish = ["owner", "admin"].includes(ctx.role);
  const canEditSlug = ["owner", "admin"].includes(ctx.role);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Profil Calon</h1>
        <p className="text-sm text-ink-muted">Identitas, biografi, dan kontak publik calon.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <SetupProgress current={2} hasEntitlement={ctx.hasEntitlement} />
      <ProfileForm
        workspaceId={ctx.workspaceId}
        profile={result.data}
        canEdit={canEdit}
        canPublish={canPublish}
        canEditSlug={canEditSlug}
      />
    </div>
  );
}
