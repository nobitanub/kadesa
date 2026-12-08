import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { listVisionMissionItems } from "@/modules/candidate/profile-actions";
import { listDocuments } from "@/modules/candidate/document-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { VisionMissionEditor } from "@/components/candidate/vision-mission-editor";

/** S06 — Visi-misi. */
export default async function VisiMisiPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const [itemsResult, docsResult] = await Promise.all([
    listVisionMissionItems(ctx.workspaceId),
    listDocuments(ctx.workspaceId, { category: "Visi-misi", limit: 100 }),
  ]);
  if (!itemsResult.ok) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold text-navy">Visi &amp; Misi</h1>
        </header>
        <p role="alert" className="text-sm text-danger">{itemsResult.error.message}</p>
      </div>
    );
  }
  const canEdit = ["owner", "admin", "editor"].includes(ctx.role);
  const canPublish = ["owner", "admin"].includes(ctx.role);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Visi &amp; Misi</h1>
        <p className="text-sm text-ink-muted">Satu pernyataan visi dan daftar misi bernomor.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <VisionMissionEditor
        workspaceId={ctx.workspaceId}
        items={itemsResult.data}
        canEdit={canEdit}
        canPublish={canPublish}
        relatedDocCount={docsResult.ok ? docsResult.data.length : 0}
      />
    </div>
  );
}
