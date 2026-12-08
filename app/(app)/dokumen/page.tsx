import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { listDocuments } from "@/modules/candidate/document-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { DocumentManager } from "@/components/documents/document-manager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DOCUMENT_CATEGORIES } from "@/lib/validations/document";
import { hasCapability } from "@/lib/permissions/roles";

/** S15 — Dokumen: pencarian + filter kategori/visibilitas + upload nyata. */
export default async function DokumenPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kategori?: string; visibilitas?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const q = sp.q || undefined;
  const category = sp.kategori || undefined;
  const visibility = sp.visibilitas || undefined;
  const result = await listDocuments(ctx.workspaceId, {
    ...(category ? { category: category as (typeof DOCUMENT_CATEGORIES)[number] } : {}),
    ...(visibility ? { visibility: visibility as "private" | "team" } : {}),
    ...(q ? { q } : {}),
    limit: 50,
  });
  const canWrite = hasCapability(ctx.role, "manageDocuments") && ctx.hasEntitlement;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Dokumen</h1>
        <p className="text-sm text-ink-muted">
          {result.ok ? `${result.data.length} dokumen` : "Daftar dokumen."}
        </p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <form method="get" className="flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q ?? ""} placeholder="Cari dokumen…" aria-label="Cari dokumen" className="w-56" />
        <select name="kategori" defaultValue={category ?? ""} aria-label="Filter kategori" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="">Semua kategori</option>
          {DOCUMENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select name="visibilitas" defaultValue={visibility ?? ""} aria-label="Filter visibilitas" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="">Semua visibilitas</option>
          <option value="private">Pribadi</option>
          <option value="team">Tim</option>
        </select>
        <Button type="submit" variant="outline">Terapkan</Button>
      </form>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : (
        <DocumentManager workspaceId={ctx.workspaceId} documents={result.data} canWrite={canWrite} />
      )}
    </div>
  );
}
