import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { listTasks } from "@/modules/candidate/task-actions";
import { listMembers } from "@/modules/workspace/actions";
import { listPrograms } from "@/modules/candidate/program-actions";
import { listEvents } from "@/modules/candidate/event-actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { TaskForm } from "@/components/tasks/task-form";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS } from "@/modules/candidate/types";
import { formatTanggal } from "@/lib/utils";
import { hasCapability } from "@/lib/permissions/roles";

/** S12 — Daftar tugas (list + filter). Tanpa Kanban. */
export default async function TugasPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; q?: string; prioritas?: string; assignee?: string; baru?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const filter = sp.filter ?? "aktif";
  const q = sp.q || undefined;
  const priority = sp.prioritas || undefined;
  const assignee = sp.assignee || undefined;
  const result = await listTasks(ctx.workspaceId, {
    status: filter as "aktif" | "terlambat",
    ...(q ? { q } : {}),
    ...(priority ? { priority: priority as "low" | "normal" | "high" | "urgent" } : {}),
    ...(assignee ? { assignee_user_id: assignee } : {}),
    limit: 50,
  });
  const tasks = result.ok ? result.data.tasks : [];
  const total = result.ok ? result.data.totalCount : 0;
  const membersResult = await listMembers(ctx.workspaceId).catch(() => null);
  const members = membersResult && membersResult.ok ? membersResult.data : [];
  const programsResult = await listPrograms(ctx.workspaceId, { limit: 50 }).catch(() => null);
  const programs = programsResult && programsResult.ok ? programsResult.data.map((p) => ({ id: p.id, title: p.title })) : [];
  const eventsResult = await listEvents(ctx.workspaceId, { filter: "semua", limit: 50 }).catch(() => null);
  const events = eventsResult && eventsResult.ok ? eventsResult.data.map((e) => ({ id: e.id, title: e.title })) : [];
  const canWrite = hasCapability(ctx.role, "manageTasks") && ctx.hasEntitlement;
  const showForm = sp.baru === "1" && canWrite;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Tugas</h1>
          <p className="text-sm text-ink-muted">{result.ok ? `${total} tugas` : "Daftar tugas."}</p>
        </div>
        {canWrite ? (
          <Button asChild>
            <Link href="/tugas?baru=1">Tambah tugas</Link>
          </Button>
        ) : null}
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      {showForm ? (
        <Card>
          <CardContent className="p-5">
            <TaskForm workspaceId={ctx.workspaceId} members={members} programs={programs} events={events} canWrite={canWrite} />
          </CardContent>
        </Card>
      ) : null}
      <form method="get" className="flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q ?? ""} placeholder="Cari tugas…" aria-label="Cari tugas" className="w-56" />
        <select name="filter" defaultValue={filter} aria-label="Filter status" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="aktif">Aktif</option>
          <option value="terlambat">Terlambat</option>
          {(Object.keys(TASK_STATUS_LABELS) as (keyof typeof TASK_STATUS_LABELS)[]).map((s) => (
            <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
          ))}
        </select>
        <select name="prioritas" defaultValue={priority ?? ""} aria-label="Filter prioritas" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="">Semua prioritas</option>
          {(Object.keys(TASK_PRIORITY_LABELS) as (keyof typeof TASK_PRIORITY_LABELS)[]).map((p) => (
            <option key={p} value={p}>{TASK_PRIORITY_LABELS[p]}</option>
          ))}
        </select>
        <select name="assignee" defaultValue={assignee ?? ""} aria-label="Filter penanggung jawab" className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
          <option value="">Semua anggota</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId}</option>
          ))}
        </select>
        <Button type="submit" variant="outline">Terapkan</Button>
      </form>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : tasks.length === 0 ? (
        <EmptyState
          title="Belum ada tugas"
          description="Tambah tugas pertama untuk tim — beri judul, tenggat, dan penanggung jawab."
          action={canWrite ? <Button asChild><Link href="/tugas?baru=1">Tambah tugas</Link></Button> : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {tasks.map((t) => {
            const assigneeName = members.find((m) => m.userId === t.assigneeUserId)?.displayName;
            return (
              <li key={t.id}>
                <Link href={`/tugas/${t.id}`} className="block">
                  <Card className="transition-colors hover:border-action">
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-navy">{t.title}</p>
                        <p className="text-sm text-ink-muted">
                          {TASK_PRIORITY_LABELS[t.priority as keyof typeof TASK_PRIORITY_LABELS] ?? t.priority}
                          {t.dueAt ? ` · Tenggat ${formatTanggal(t.dueAt)}` : ""}
                          {assigneeName ? ` · ${assigneeName}` : " · Belum ada penanggung jawab"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {t.isOverdue ? <Badge variant="destructive">Terlambat</Badge> : null}
                        <Badge variant={t.status === "done" ? "success" : "outline"}>
                          {TASK_STATUS_LABELS[t.status as keyof typeof TASK_STATUS_LABELS] ?? t.status}
                        </Badge>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
