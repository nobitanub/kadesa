"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createTask, updateTask, changeTaskStatus } from "@/modules/candidate/task-actions";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS, type TaskPriority, type TaskStatus } from "@/modules/candidate/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * S12 — Form tugas (buat + ubah) + checkbox selesaikan dengan toast
 * Urungkan 8 detik (kompensasi server: kembali ke status sebelumnya).
 * Tanpa Kanban.
 */
export function TaskForm({
  workspaceId,
  task,
  members,
  programs,
  events,
  canWrite,
}: {
  workspaceId: string;
  task?: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    priority: string;
    assigneeUserId: string | null;
    dueAt: string | null;
    programId: string | null;
    eventId: string | null;
  };
  members: { userId: string; displayName: string | null }[];
  programs: { id: string; title: string }[];
  events: { id: string; title: string }[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [priority, setPriority] = useState(task?.priority ?? "normal");
  const [assigneeId, setAssigneeId] = useState(task?.assigneeUserId ?? "");
  const [dueDate, setDueDate] = useState(task?.dueAt ? task.dueAt.slice(0, 10) : "");
  const [programId, setProgramId] = useState(task?.programId ?? "");
  const [eventId, setEventId] = useState(task?.eventId ?? "");
  const [status, setStatus] = useState(task?.status ?? "todo");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ taskId: string; prevStatus: TaskStatus } | null>(null);

  const save = () => {
    if (title.trim().length < 3 || title.trim().length > 120) {
      setError("Judul tugas harus 3–120 karakter.");
      return;
    }
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      const dueIso = dueDate ? `${dueDate}T00:00:00+07:00` : null;
      const r = task
        ? await updateTask(workspaceId, {
            task_id: task.id,
            title: title.trim(),
            description: description.trim() || null,
            priority: priority as TaskPriority,
            assignee_user_id: assigneeId || null,
            due_at: dueIso,
            program_id: programId || null,
            event_id: eventId || null,
          })
        : await createTask(workspaceId, {
            title: title.trim(),
            description: description.trim() || null,
            priority: priority as TaskPriority,
            assignee_user_id: assigneeId || null,
            due_at: dueIso,
            program_id: programId || null,
            event_id: eventId || null,
          });
      if (r.ok) {
        setOkMsg(task ? "Tugas diubah." : "Tugas dibuat.");
        router.refresh();
        if (!task) router.push("/tugas");
      } else setError(r.error.message);
    });
  };

  const toggleDone = (checked: boolean) => {
    if (!task) return;
    const prev = task.status as TaskStatus;
    const next: TaskStatus = checked ? "done" : "in_progress";
    setStatus(next);
    startTransition(async () => {
      const r = await changeTaskStatus(workspaceId, { task_id: task.id, to_status: next });
      if (r.ok) {
        if (checked) {
          setUndo({ taskId: task.id, prevStatus: prev });
          window.setTimeout(() => setUndo(null), 8000);
        }
        router.refresh();
      } else {
        setStatus(prev);
        setError(r.error.message);
      }
    });
  };

  const undoDone = () => {
    if (!undo) return;
    const u = undo;
    setUndo(null);
    startTransition(async () => {
      const r = await changeTaskStatus(workspaceId, { task_id: u.taskId, to_status: u.prevStatus });
      if (r.ok) {
        setStatus(u.prevStatus);
        router.refresh();
      } else setError(r.error.message);
    });
  };

  return (
    <div className="space-y-4">
      {task && canWrite ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={status === "done"}
            onChange={(e) => toggleDone(e.target.checked)}
            disabled={pending || status === "cancelled"}
            className="h-5 w-5"
            aria-label="Tandai tugas selesai"
          />
          Tandai selesai
          {status === "done" ? <span className="text-success">· Selesai</span> : null}
        </label>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="task-title">Judul tugas *</Label>
        <Input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canWrite} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="task-desc">Deskripsi</Label>
        <textarea
          id="task-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={!canWrite}
          rows={3}
          className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="task-priority">Prioritas</Label>
          <select id="task-priority" value={priority} onChange={(e) => setPriority(e.target.value)} disabled={!canWrite} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            {(Object.keys(TASK_PRIORITY_LABELS) as TaskPriority[]).map((p) => (
              <option key={p} value={p}>{TASK_PRIORITY_LABELS[p]}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-assignee">Penanggung jawab</Label>
          <select id="task-assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} disabled={!canWrite} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            <option value="">— Belum ditentukan —</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-due">Tenggat</Label>
          <Input id="task-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!canWrite} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-program">Program terkait</Label>
          <select id="task-program" value={programId} onChange={(e) => setProgramId(e.target.value)} disabled={!canWrite} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            <option value="">— Tanpa program —</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="task-event">Agenda terkait</Label>
          <select id="task-event" value={eventId} onChange={(e) => setEventId(e.target.value)} disabled={!canWrite} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            <option value="">— Tanpa agenda —</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>{ev.title}</option>
            ))}
          </select>
        </div>
        {task && canWrite ? (
          <div className="space-y-1.5">
            <Label htmlFor="task-status">Status</Label>
            <select
              id="task-status"
              value={status}
              onChange={(e) => {
                const next = e.target.value as TaskStatus;
                setStatus(next);
                startTransition(async () => {
                  const r = await changeTaskStatus(workspaceId, { task_id: task.id, to_status: next });
                  if (r.ok) router.refresh();
                  else {
                    setStatus(task.status);
                    setError(r.error.message);
                  }
                });
              }}
              disabled={pending}
              className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
            >
              {(Object.keys(TASK_STATUS_LABELS) as TaskStatus[]).map((s) => (
                <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
      {canWrite ? (
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? "Menyimpan…" : task ? "Simpan perubahan" : "Buat tugas"}
        </Button>
      ) : null}
      {undo ? (
        <div role="status" className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-navy px-4 py-3 text-sm text-white shadow-lg md:bottom-8">
          <span>Tugas ditandai selesai.</span>
          <button type="button" onClick={undoDone} className="min-h-11 font-semibold text-white underline underline-offset-4">
            Urungkan
          </button>
        </div>
      ) : null}
    </div>
  );
}
