import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { getTaskDetail } from "@/modules/candidate/task-actions";
import { listMembers } from "@/modules/workspace/actions";
import { listPrograms } from "@/modules/candidate/program-actions";
import { listEvents } from "@/modules/candidate/event-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { TaskForm } from "@/components/tasks/task-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS } from "@/modules/candidate/types";
import { formatTanggal, formatJam } from "@/lib/utils";
import { hasCapability } from "@/lib/permissions/roles";

/** S13 — Detail tugas + riwayat status. "Selesai tepat waktu" dari history (changed_at <= due_at). */
export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const { id } = await params;
  const result = await getTaskDetail(ctx.workspaceId, id);
  if (!result.ok) notFound();
  const membersResult = await listMembers(ctx.workspaceId).catch(() => null);
  const members = membersResult && membersResult.ok ? membersResult.data : [];
  const programsResult = await listPrograms(ctx.workspaceId, { limit: 50 }).catch(() => null);
  const programs = programsResult && programsResult.ok ? programsResult.data.map((p) => ({ id: p.id, title: p.title })) : [];
  const eventsResult = await listEvents(ctx.workspaceId, { filter: "semua", limit: 50 }).catch(() => null);
  const events = eventsResult && eventsResult.ok ? eventsResult.data.map((e) => ({ id: e.id, title: e.title })) : [];
  const canWrite = hasCapability(ctx.role, "manageTasks") && ctx.hasEntitlement;
  const { task: t, history } = result.data;
  const assigneeName = members.find((m) => m.userId === t.assigneeUserId)?.displayName;
  const programTitle = programs.find((p) => p.id === t.programId)?.title;
  const eventTitle = events.find((e) => e.id === t.eventId)?.title;
  const doneEntry = history.find((h) => h.toStatus === "done");

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-ink-muted">
          <Link href="/tugas" className="text-action underline-offset-4 hover:underline">← Semua tugas</Link>
        </p>
        <h1 className="mt-1 text-2xl font-bold text-navy">{t.title}</h1>
        <p className="text-sm text-ink-muted">
          <Badge variant={t.status === "done" ? "success" : "outline"}>
            {TASK_STATUS_LABELS[t.status as keyof typeof TASK_STATUS_LABELS] ?? t.status}
          </Badge>
          {" "}
          {TASK_PRIORITY_LABELS[t.priority as keyof typeof TASK_PRIORITY_LABELS] ?? t.priority}
          {t.isOverdue ? " · Terlambat" : ""}
          {doneEntry && doneEntry.onTime === true ? " · Selesai tepat waktu" : ""}
          {doneEntry && doneEntry.onTime === false ? " · Selesai melewati tenggat" : ""}
        </p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      <Card>
        <CardContent className="space-y-2 p-5 text-sm">
          {t.description ? <p>{t.description}</p> : null}
          <p><span className="text-ink-muted">Penanggung jawab: </span>{assigneeName ?? "Belum ditentukan"}</p>
          <p><span className="text-ink-muted">Tenggat: </span>{t.dueAt ? formatTanggal(t.dueAt) : "—"}</p>
          <p><span className="text-ink-muted">Program: </span>{programTitle ?? "—"}</p>
          <p><span className="text-ink-muted">Agenda: </span>{eventTitle ?? "—"}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Riwayat status</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada perubahan status tercatat.</p>
          ) : (
            <ol className="space-y-2">
              {history.map((h, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-ink">
                    {h.fromStatus ? `${TASK_STATUS_LABELS[h.fromStatus as keyof typeof TASK_STATUS_LABELS] ?? h.fromStatus} → ` : ""}
                    {TASK_STATUS_LABELS[h.toStatus as keyof typeof TASK_STATUS_LABELS] ?? h.toStatus}
                    {h.toStatus === "done" && h.onTime === true ? " · Selesai tepat waktu" : ""}
                    {h.toStatus === "done" && h.onTime === false ? " · Selesai melewati tenggat" : ""}
                  </span>
                  <span className="text-ink-muted">{formatTanggal(h.changedAt)} · {formatJam(h.changedAt)}</span>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Ubah tugas</CardTitle>
          </CardHeader>
          <CardContent>
            <TaskForm
              workspaceId={ctx.workspaceId}
              task={t}
              members={members}
              programs={programs}
              events={events}
              canWrite={canWrite}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
