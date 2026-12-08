import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { getProgramDetail } from "@/modules/candidate/program-actions";
import { listTasks } from "@/modules/candidate/task-actions";
import { listMembers } from "@/modules/workspace/actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { ProgramForm } from "@/components/program/program-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { PROGRAM_STATUS_LABELS, TASK_STATUS_LABELS } from "@/modules/candidate/types";
import { formatTanggal } from "@/lib/utils";
import { hasCapability } from "@/lib/permissions/roles";

/** S08 — Detail program + tugas terkait + progres. */
export default async function ProgramDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const { id } = await params;
  const [detail, tasksResult] = await Promise.all([
    getProgramDetail(ctx.workspaceId, id),
    listTasks(ctx.workspaceId, { program_id: id, limit: 50 }),
  ]);
  if (!detail.ok) notFound();
  const membersResult = await listMembers(ctx.workspaceId).catch(() => null);
  const members = membersResult && membersResult.ok ? membersResult.data : [];
  const canWrite = hasCapability(ctx.role, "managePrograms") && ctx.hasEntitlement;
  const d = detail.data;
  const tasks = tasksResult.ok ? tasksResult.data.tasks : [];
  const ownerName = members.find((m) => m.userId === d.ownerUserId)?.displayName;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-ink-muted">
          <Link href="/program" className="text-action underline-offset-4 hover:underline">← Semua program</Link>
        </p>
        <h1 className="mt-1 text-2xl font-bold text-navy">{d.title}</h1>
        <p className="text-sm text-ink-muted">
          {d.category} · <Badge>{PROGRAM_STATUS_LABELS[d.status as keyof typeof PROGRAM_STATUS_LABELS] ?? d.status}</Badge>
        </p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <Card>
        <CardHeader>
          <CardTitle>Progres program</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-ink">
            {d.taskDoneCount} dari {d.taskCount} tugas selesai ({Math.round(d.progress * 100)}%).
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-navy-100" role="progressbar" aria-valuenow={Math.round(d.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Progres program">
            <div className="h-full bg-teal" style={{ width: `${Math.round(d.progress * 100)}%` }} />
          </div>
          <dl className="mt-4 space-y-1 text-sm">
            <div className="flex gap-2"><dt className="text-ink-muted">Penanggung jawab:</dt><dd className="text-ink">{ownerName ?? "Belum ditentukan"}</dd></div>
            <div className="flex gap-2"><dt className="text-ink-muted">Rentang:</dt><dd className="text-ink">{d.startDate ? formatTanggal(d.startDate) : "—"} s.d. {d.endDate ? formatTanggal(d.endDate) : "—"}</dd></div>
          </dl>
          {d.description ? <p className="mt-3 text-sm text-ink">{d.description}</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Tugas terkait</CardTitle>
        </CardHeader>
        <CardContent>
          {tasks.length === 0 ? (
            <EmptyState title="Belum ada tugas" description="Program ini belum memiliki tugas terkait." />
          ) : (
            <ul className="divide-y divide-line">
              {tasks.map((t) => (
                <li key={t.id}>
                  <Link href={`/tugas/${t.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
                    <span className="text-navy">{t.title}</span>
                    <span className="text-ink-muted">{TASK_STATUS_LABELS[t.status as keyof typeof TASK_STATUS_LABELS] ?? t.status}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Ubah program</CardTitle>
          </CardHeader>
          <CardContent>
            <ProgramForm
              workspaceId={ctx.workspaceId}
              program={{
                id: d.id,
                title: d.title,
                description: d.description,
                category: d.category,
                status: d.status,
                ownerUserId: d.ownerUserId,
                startDate: d.startDate,
                endDate: d.endDate,
              }}
              members={members}
              canWrite={canWrite}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
