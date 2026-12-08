import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { listPrograms } from "@/modules/candidate/program-actions";
import { listMembers } from "@/modules/workspace/actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { ProgramForm } from "@/components/program/program-form";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PROGRAM_CATEGORIES, PROGRAM_STATUS_LABELS } from "@/modules/candidate/types";
import { hasCapability } from "@/lib/permissions/roles";

/** S07 — Daftar program. Filter default "Semua kecuali Diarsipkan". */
export default async function ProgramPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; kategori?: string; baru?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const status = sp.status ?? "active-except-archived";
  const category = sp.kategori || undefined;
  const q = sp.q || undefined;
  const result = await listPrograms(ctx.workspaceId, {
    ...(status !== "semua" ? { status: status as "active-except-archived" } : {}),
    ...(category ? { category: category as (typeof PROGRAM_CATEGORIES)[number] } : {}),
    ...(q ? { q } : {}),
  });
  const membersResult = await listMembers(ctx.workspaceId).catch(() => null);
  const members = membersResult && membersResult.ok ? membersResult.data : [];
  const canWrite = hasCapability(ctx.role, "managePrograms") && ctx.hasEntitlement;
  const showForm = sp.baru === "1" && canWrite;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Program</h1>
          <p className="text-sm text-ink-muted">
            {result.ok ? `${result.data.length} program` : "Daftar program kerja."}
          </p>
        </div>
        {canWrite ? (
          <Button asChild>
            <Link href="/program?baru=1">Buat program</Link>
          </Button>
        ) : null}
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      {showForm ? (
        <Card>
          <CardContent className="p-5">
            <ProgramForm workspaceId={ctx.workspaceId} members={members} canWrite={canWrite} />
          </CardContent>
        </Card>
      ) : null}
      <form method="get" className="flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q ?? ""} placeholder="Cari program…" aria-label="Cari program" className="w-56" />
        <select name="status" defaultValue={status} aria-label="Filter status" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="active-except-archived">Semua kecuali Diarsipkan</option>
          <option value="semua">Semua</option>
          {(Object.keys(PROGRAM_STATUS_LABELS) as (keyof typeof PROGRAM_STATUS_LABELS)[]).map((s) => (
            <option key={s} value={s}>{PROGRAM_STATUS_LABELS[s]}</option>
          ))}
        </select>
        <select name="kategori" defaultValue={category ?? ""} aria-label="Filter kategori" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="">Semua kategori</option>
          {PROGRAM_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <Button type="submit" variant="outline">Terapkan</Button>
      </form>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : result.data.length === 0 ? (
        <EmptyState
          title="Belum ada program"
          description="Buat program kerja pertama Anda — mis. perbaikan jalan atau posyandu keliling."
          action={canWrite ? <Button asChild><Link href="/program?baru=1">Buat program</Link></Button> : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {result.data.map((p) => (
            <li key={p.id}>
              <Link href={`/program/${p.id}`} className="block">
                <Card className="transition-colors hover:border-action">
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-navy">{p.title}</p>
                      <p className="text-sm text-ink-muted">
                        {p.category} · {p.taskDoneCount} dari {p.taskCount} tugas selesai
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-navy">{Math.round(p.progress * 100)}%</span>
                      <Badge variant={p.status === "archived" ? "secondary" : p.status === "active" ? "success" : "outline"}>
                        {PROGRAM_STATUS_LABELS[p.status as keyof typeof PROGRAM_STATUS_LABELS] ?? p.status}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
