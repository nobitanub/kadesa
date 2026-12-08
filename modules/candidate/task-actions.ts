"use server";

import { revalidatePath } from "next/cache";
import { requireMembership } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  assignTaskSchema,
  changeTaskStatusSchema,
  createTaskSchema,
  listTasksSchema,
  unassignTaskSchema,
  updateTaskSchema,
  type AssignTaskInput,
  type ChangeTaskStatusInput,
  type CreateTaskInput,
  type ListTasksInput,
  type UnassignTaskInput,
  type UpdateTaskInput,
} from "@/lib/validations/task";
import {
  isLegalTaskTransition,
  taskReopenNeedsPrivilegedRole,
  todayJakartaDate,
} from "@/lib/domain/state-machines";
import { escapeIlikePattern } from "@/lib/utils";
import { isOverdue } from "@/modules/candidate/types";
import { writeAuditLog } from "@/lib/audit/write";
import { createNotification } from "@/lib/notifications/notify";
import { isActiveMemberId, requireWriteContext } from "./helpers";

/**
 * Tugas (S12, S13) — §5.6 arsitektur.
 * Tanpa hard delete (G1-R12): batal = status cancelled (terminal mutlak).
 * Member: hanya tugasnya. "Tepat waktu" dari task_status_history.
 * Riwayat status ditulis trigger 0002 otomatis.
 */

const PRIVILEGED_ROLES = ["owner", "admin", "editor", "coordinator"];

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigneeUserId: string | null;
  dueAt: string | null;
  programId: string | null;
  eventId: string | null;
  isOverdue: boolean;
  version: number;
}

function toTaskRow(r: Record<string, unknown>): TaskRow {
  return {
    id: r.id as string,
    title: r.title as string,
    description: (r.description as string | null) ?? null,
    status: r.status as string,
    priority: r.priority as string,
    assigneeUserId: (r.assignee_user_id as string | null) ?? null,
    dueAt: (r.due_at as string | null) ?? null,
    programId: (r.program_id as string | null) ?? null,
    eventId: (r.event_id as string | null) ?? null,
    isOverdue:
      (r.due_at as string | null)
        ? isOverdue(r.due_at as string) &&
          ["todo", "in_progress", "blocked"].includes(r.status as string)
        : false,
    version: (r.version as number) ?? 1,
  };
}

export async function listTasks(
  workspaceId: string,
  input: ListTasksInput = {},
): Promise<ActionResult<{ tasks: TaskRow[]; totalCount: number }>> {
  const parsed = listTasksSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    let query = ctx.supabase
      .from("tasks")
      .select("id, title, description, status, priority, assignee_user_id, due_at, program_id, event_id, version", { count: "exact" })
      .eq("workspace_id", workspaceId);
    const status = parsed.data.status;
    if (status === "aktif") {
      query = query.in("status", ["todo", "in_progress", "blocked"]);
    } else if (status === "terlambat") {
      query = query
        .lt("due_at", `${todayJakartaDate()}T00:00:00+07:00`)
        .in("status", ["todo", "in_progress", "blocked"]);
    } else if (status) {
      query = query.eq("status", status);
    }
    if (parsed.data.priority) query = query.eq("priority", parsed.data.priority);
    if (parsed.data.assignee_user_id) query = query.eq("assignee_user_id", parsed.data.assignee_user_id);
    if (parsed.data.program_id) query = query.eq("program_id", parsed.data.program_id);
    if (parsed.data.event_id) query = query.eq("event_id", parsed.data.event_id);
    if (parsed.data.due_before) query = query.lt("due_at", parsed.data.due_before);
    if (parsed.data.q) query = query.ilike("title", `%${escapeIlikePattern(parsed.data.q)}%`);
    // S-05: Member difilter di DB — sebelumnya totalCount dihitung SEBELUM
    // filter Member (bocor jumlah total) dan limit diterapkan sebelum
    // filter (halaman bisa kosong sebagian).
    if (ctx.role === "member") {
      query = query.or(`assignee_user_id.eq.${ctx.user.id},created_by.eq.${ctx.user.id}`);
    }
    const { data, error, count } = await query
      .order("created_at", { ascending: false })
      .limit(parsed.data.limit ?? 20);
    if (error) throw new Error("UNKNOWN");
    const rows = (data ?? []).map((r) => toTaskRow(r as Record<string, unknown>));
    return ok({ tasks: rows, totalCount: count ?? rows.length });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getTaskDetail(
  workspaceId: string,
  taskId: string,
): Promise<
  ActionResult<{
    task: TaskRow;
    history: { fromStatus: string | null; toStatus: string; changedBy: string | null; changedAt: string; onTime: boolean | null }[];
  }>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data, error } = await ctx.supabase
      .from("tasks")
      .select("id, title, description, status, priority, assignee_user_id, due_at, program_id, event_id, version")
      .eq("workspace_id", workspaceId)
      .eq("id", taskId)
      .maybeSingle();
    if (error || !data) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    const task = toTaskRow(data as unknown as Record<string, unknown>);
    if (ctx.role === "member" && task.assigneeUserId !== ctx.user.id) {
      return fail("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);
    }
    const { data: historyRows } = await ctx.supabase
      .from("task_status_history")
      .select("from_status, to_status, changed_by, changed_at")
      .eq("workspace_id", workspaceId)
      .eq("task_id", taskId)
      .order("changed_at", { ascending: true });
    const history = (historyRows ?? []).map((h) => {
      const changedAt = h.changed_at as string;
      const onTime =
        (h.to_status as string) === "done" && task.dueAt
          ? new Date(changedAt).getTime() <= new Date(task.dueAt).getTime()
          : null;
      return {
        fromStatus: (h.from_status as string | null) ?? null,
        toStatus: h.to_status as string,
        changedBy: (h.changed_by as string | null) ?? null,
        changedAt,
        onTime,
      };
    });
    return ok({ task, history });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function createTask(
  workspaceId: string,
  input: CreateTaskInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createTaskSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageTasks", "createTask");
    // Member: hanya untuk dirinya sendiri.
    if (ctx.role === "member" && parsed.data.assignee_user_id && parsed.data.assignee_user_id !== ctx.user.id) {
      throw new Error("FORBIDDEN");
    }
    if (parsed.data.assignee_user_id) {
      const active = await isActiveMemberId(ctx.supabase, workspaceId, parsed.data.assignee_user_id);
      if (!active) throw new Error("VALIDATION");
    }
    const { data, error } = await ctx.supabase
      .from("tasks")
      .insert({
        workspace_id: workspaceId,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        status: "todo",
        priority: parsed.data.priority,
        assignee_user_id: parsed.data.assignee_user_id ?? null,
        due_at: parsed.data.due_at ?? null,
        program_id: parsed.data.program_id ?? null,
        event_id: parsed.data.event_id ?? null,
        created_by: ctx.user.id,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "task_created",
      entityType: "task",
      entityId: data.id as string,
      metadata: { title: parsed.data.title },
    });
    if (parsed.data.assignee_user_id && parsed.data.assignee_user_id !== ctx.user.id) {
      await createNotification({
        workspaceId,
        recipientUserId: parsed.data.assignee_user_id,
        type: "task_assigned",
        title: "Tugas baru untuk Anda",
        body: parsed.data.title,
      });
    }
    revalidatePath("/tugas");
    return ok({ id: data.id as string });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function updateTask(
  workspaceId: string,
  input: UpdateTaskInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = updateTaskSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageTasks", "updateTask");
    const { data: existing } = await ctx.supabase
      .from("tasks")
      .select("id, version, status, assignee_user_id")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.task_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if (ctx.role === "member" && (existing.assignee_user_id as string | null) !== ctx.user.id) {
      throw new Error("FORBIDDEN");
    }
    if ((existing.status as string) === "cancelled") throw new Error("VALIDATION");
    if (parsed.data.assignee_user_id) {
      const active = await isActiveMemberId(ctx.supabase, workspaceId, parsed.data.assignee_user_id);
      if (!active) throw new Error("VALIDATION");
    }
    const patch: Record<string, unknown> = {
      version: ((existing.version as number) ?? 1) + 1,
      sync_status: "synced",
      synced_at: new Date().toISOString(),
    };
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.priority !== undefined) patch.priority = parsed.data.priority;
    if (parsed.data.assignee_user_id !== undefined) patch.assignee_user_id = parsed.data.assignee_user_id;
    if (parsed.data.due_at !== undefined) patch.due_at = parsed.data.due_at;
    if (parsed.data.program_id !== undefined) patch.program_id = parsed.data.program_id;
    if (parsed.data.event_id !== undefined) patch.event_id = parsed.data.event_id;
    const { error } = await ctx.supabase
      .from("tasks")
      .update(patch)
      .eq("id", parsed.data.task_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "task_updated",
      entityType: "task",
      entityId: parsed.data.task_id,
    });
    return ok({ id: parsed.data.task_id });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function changeTaskStatus(
  workspaceId: string,
  input: ChangeTaskStatusInput,
): Promise<ActionResult<{ status: string }>> {
  const parsed = changeTaskStatusSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageTasks", "changeTaskStatus");
    const { data: existing } = await ctx.supabase
      .from("tasks")
      .select("id, version, status, assignee_user_id, created_by")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.task_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if (ctx.role === "member" && (existing.assignee_user_id as string | null) !== ctx.user.id) {
      throw new Error("FORBIDDEN");
    }
    if (
      !isLegalTaskTransition(existing.status as never, parsed.data.to_status as never)
    ) {
      throw new Error("VALIDATION");
    }
    if (
      taskReopenNeedsPrivilegedRole(existing.status as never, parsed.data.to_status as never) &&
      !PRIVILEGED_ROLES.includes(ctx.role)
    ) {
      throw new Error("FORBIDDEN");
    }
    const { error } = await ctx.supabase
      .from("tasks")
      .update({
        status: parsed.data.to_status,
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.task_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "task_status_changed",
      entityType: "task",
      entityId: parsed.data.task_id,
      metadata: { from_status: existing.status as string, to_status: parsed.data.to_status },
    });
    if (["done", "blocked"].includes(parsed.data.to_status)) {
      const notifyUserId =
        (existing.assignee_user_id as string | null) ?? (existing.created_by as string | null);
      if (notifyUserId && notifyUserId !== ctx.user.id) {
        await createNotification({
          workspaceId,
          recipientUserId: notifyUserId,
          type: "task_status_changed",
          title: `Tugas berubah menjadi ${parsed.data.to_status}`,
          body: "",
        });
      }
    }
    return ok({ status: parsed.data.to_status });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function assignTask(
  workspaceId: string,
  input: AssignTaskInput,
): Promise<ActionResult<{ assigneeUserId: string }>> {
  const parsed = assignTaskSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    // Member TIDAK boleh menetapkan tugas.
    const ctx = await requireWriteContext(workspaceId, "manageTasks", "assignTask");
    if (ctx.role === "member") throw new Error("FORBIDDEN");
    const active = await isActiveMemberId(ctx.supabase, workspaceId, parsed.data.assignee_user_id);
    if (!active) throw new Error("VALIDATION");
    const { data: existing } = await ctx.supabase
      .from("tasks")
      .select("id, version, status")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.task_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if ((existing.status as string) === "cancelled") throw new Error("VALIDATION");
    const { error } = await ctx.supabase
      .from("tasks")
      .update({
        assignee_user_id: parsed.data.assignee_user_id,
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.task_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "task_assigned",
      entityType: "task",
      entityId: parsed.data.task_id,
      metadata: { assignee_user_id: parsed.data.assignee_user_id },
    });
    await createNotification({
      workspaceId,
      recipientUserId: parsed.data.assignee_user_id,
      type: "task_assigned",
      title: "Tugas diberikan kepada Anda",
      body: "",
    });
    return ok({ assigneeUserId: parsed.data.assignee_user_id });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function unassignTask(
  workspaceId: string,
  input: UnassignTaskInput,
): Promise<ActionResult<{ unassigned: boolean }>> {
  const parsed = unassignTaskSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageTasks", "unassignTask");
    if (ctx.role === "member") throw new Error("FORBIDDEN");
    const { data: existing } = await ctx.supabase
      .from("tasks")
      .select("id, version, status")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.task_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    const { error } = await ctx.supabase
      .from("tasks")
      .update({
        assignee_user_id: null,
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.task_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "task_unassigned",
      entityType: "task",
      entityId: parsed.data.task_id,
    });
    return ok({ unassigned: true });
  } catch (error) {
    return failFromThrown(error);
  }
}
