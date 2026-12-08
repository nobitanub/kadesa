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
import { escapeIlikePattern } from "@/lib/utils";
import {
  cancelEventSchema,
  changeEventStatusSchema,
  createEventSchema,
  listEventsSchema,
  recordEventOutcomeSchema,
  updateEventSchema,
  type CancelEventInput,
  type ChangeEventStatusInput,
  type CreateEventInput,
  type ListEventsInput,
  type RecordEventOutcomeInput,
  type UpdateEventInput,
} from "@/lib/validations/event";
import { isLegalEventTransition, todayJakartaDate } from "@/lib/domain/state-machines";
import { writeAuditLog } from "@/lib/audit/write";
import { createNotification } from "@/lib/notifications/notify";
import { isActiveMemberId, requireWriteContext } from "./helpers";
import type { WorkspaceContext } from "@/lib/auth/context";
import { getEntitlementStatus } from "@/lib/entitlements/guard";

/**
 * Agenda (S09–S11) — §5.5 arsitektur.
 * Member: hanya event miliknya/peserta. Bentrok = peringatan, bukan blokir.
 * `completed` HANYA via recordEventOutcome.
 */

interface EventRow {
  id: string;
  title: string;
  description: string;
  location_text: string | null;
  starts_at: string;
  ends_at: string;
  status: string;
  owner_user_id: string | null;
  program_id: string | null;
  participants: string[];
  outcome_notes: string | null;
}

function toEventRow(r: Record<string, unknown>): EventRow {
  return {
    id: r.id as string,
    title: r.title as string,
    description: (r.description as string) ?? "",
    location_text: (r.location_text as string | null) ?? null,
    starts_at: r.starts_at as string,
    ends_at: r.ends_at as string,
    status: r.status as string,
    owner_user_id: (r.owner_user_id as string | null) ?? null,
    program_id: (r.program_id as string | null) ?? null,
    participants: Array.isArray(r.participants) ? (r.participants as string[]) : [],
    outcome_notes: (r.outcome_notes as string | null) ?? null,
  };
}

/** Apakah event terlihat oleh Member ini (pemilik / peserta). */
function eventVisibleToMember(row: EventRow, userId: string): boolean {
  return row.owner_user_id === userId || row.participants.includes(userId);
}

async function findConflictingEvents(
  supabase: WorkspaceContext["supabase"],
  workspaceId: string,
  startsAt: string,
  endsAt: string,
  excludeId?: string,
): Promise<string[]> {
  const { data } = await supabase
    .from("events")
    .select("id")
    .eq("workspace_id", workspaceId)
    .neq("status", "cancelled")
    .lt("starts_at", endsAt)
    .gt("ends_at", startsAt);
  return (data ?? [])
    .map((r) => r.id as string)
    .filter((id) => id !== excludeId);
}

export async function listEvents(
  workspaceId: string,
  input: ListEventsInput = {},
): Promise<ActionResult<EventRow[]>> {
  const parsed = listEventsSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    const today = todayJakartaDate();
    let query = ctx.supabase
      .from("events")
      .select("id, title, description, location_text, starts_at, ends_at, status, owner_user_id, program_id, participants, outcome_notes")
      .eq("workspace_id", workspaceId);
    const filter = parsed.data.filter ?? "semua";
    if (filter === "hari-ini") {
      query = query
        .gte("starts_at", `${today}T00:00:00+07:00`)
        .lt("starts_at", `${today}T23:59:59+07:00`);
    } else if (filter === "mendatang") {
      query = query.gte("starts_at", `${today}T00:00:00+07:00`);
    } else if (filter === "lalu") {
      query = query.lt("starts_at", `${today}T00:00:00+07:00`);
    }
    if (parsed.data.from) query = query.gte("starts_at", parsed.data.from);
    if (parsed.data.to) query = query.lte("starts_at", parsed.data.to);
    if (parsed.data.q) query = query.ilike("title", `%${escapeIlikePattern(parsed.data.q)}%`);
    const { data, error } = await query
      .order("starts_at", { ascending: true })
      .limit(parsed.data.limit ?? 50);
    if (error) throw new Error("UNKNOWN");
    let rows = (data ?? []).map((r) => toEventRow(r as Record<string, unknown>));
    if (ctx.role === "member") {
      rows = rows.filter((r) => eventVisibleToMember(r, ctx.user.id));
    }
    return ok(rows);
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getEventDetail(
  workspaceId: string,
  eventId: string,
): Promise<ActionResult<EventRow>> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data, error } = await ctx.supabase
      .from("events")
      .select("id, title, description, location_text, starts_at, ends_at, status, owner_user_id, program_id, participants, outcome_notes")
      .eq("workspace_id", workspaceId)
      .eq("id", eventId)
      .maybeSingle();
    if (error || !data) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    const row = toEventRow(data as unknown as Record<string, unknown>);
    if (ctx.role === "member" && !eventVisibleToMember(row, ctx.user.id)) {
      return fail("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);
    }
    return ok(row);
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function createEvent(
  workspaceId: string,
  input: CreateEventInput,
): Promise<
  ActionResult<{ id: string; warning?: string; conflictingEventIds?: string[] }>
> {
  const parsed = createEventSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageEvents", "createEvent");
    if (parsed.data.owner_user_id) {
      const active = await isActiveMemberId(ctx.supabase, workspaceId, parsed.data.owner_user_id);
      if (!active) throw new Error("VALIDATION");
    }
    if (parsed.data.program_id) {
      const { data: program } = await ctx.supabase
        .from("programs")
        .select("id")
        .eq("workspace_id", workspaceId)
        .eq("id", parsed.data.program_id)
        .maybeSingle();
      if (!program) throw new Error("VALIDATION");
    }
    for (const participant of parsed.data.participants ?? []) {
      const active = await isActiveMemberId(ctx.supabase, workspaceId, participant);
      if (!active) throw new Error("VALIDATION");
    }
    const conflicting = await findConflictingEvents(
      ctx.supabase,
      workspaceId,
      parsed.data.starts_at,
      parsed.data.ends_at,
    );
    const { data, error } = await ctx.supabase
      .from("events")
      .insert({
        workspace_id: workspaceId,
        title: parsed.data.title,
        description: parsed.data.description ?? "",
        location_text: parsed.data.location_text ?? null,
        starts_at: parsed.data.starts_at,
        ends_at: parsed.data.ends_at,
        status: "planned",
        owner_user_id: parsed.data.owner_user_id ?? null,
        program_id: parsed.data.program_id ?? null,
        participants: parsed.data.participants ?? [],
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "event_created",
      entityType: "event",
      entityId: data.id as string,
      metadata: { title: parsed.data.title },
    });
    revalidatePath("/agenda");
    return ok({
      id: data.id as string,
      ...(conflicting.length > 0
        ? { warning: "schedule_conflict", conflictingEventIds: conflicting }
        : {}),
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function updateEvent(
  workspaceId: string,
  input: UpdateEventInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = updateEventSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    const { data: existing } = await ctx.supabase
      .from("events")
      .select("id, version, status, owner_user_id")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.event_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    const isOwner = (existing.owner_user_id as string | null) === ctx.user.id;
    const privileged = ["owner", "admin", "editor", "coordinator"].includes(ctx.role);
    if (!privileged && !(ctx.role === "member" && isOwner)) {
      throw new Error("FORBIDDEN");
    }
    if (!privileged && ctx.role === "member") {
      // Member hanya boleh mengubah outcome/notes lewat recordEventOutcome.
      throw new Error("FORBIDDEN");
    }
    const { hasEntitlement } = await getEntitlementStatus(workspaceId);
    if (!hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
    if ((existing.status as string) === "cancelled" || (existing.status as string) === "completed") {
      throw new Error("VALIDATION");
    }
    const patch: Record<string, unknown> = {
      version: ((existing.version as number) ?? 1) + 1,
      sync_status: "synced",
      synced_at: new Date().toISOString(),
    };
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.location_text !== undefined) patch.location_text = parsed.data.location_text;
    if (parsed.data.starts_at !== undefined) patch.starts_at = parsed.data.starts_at;
    if (parsed.data.ends_at !== undefined) patch.ends_at = parsed.data.ends_at;
    if (parsed.data.owner_user_id !== undefined) patch.owner_user_id = parsed.data.owner_user_id;
    if (parsed.data.program_id !== undefined) patch.program_id = parsed.data.program_id;
    if (parsed.data.participants !== undefined) patch.participants = parsed.data.participants;
    const { error } = await ctx.supabase
      .from("events")
      .update(patch)
      .eq("id", parsed.data.event_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "event_updated",
      entityType: "event",
      entityId: parsed.data.event_id,
    });
    return ok({ id: parsed.data.event_id });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function cancelEvent(
  workspaceId: string,
  input: CancelEventInput,
): Promise<ActionResult<{ cancelled: boolean }>> {
  const parsed = cancelEventSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageEvents", "cancelEvent");
    const { data: existing } = await ctx.supabase
      .from("events")
      .select("id, version, status")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.event_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if ((existing.status as string) === "cancelled") throw new Error("VALIDATION");
    const { error } = await ctx.supabase
      .from("events")
      .update({
        status: "cancelled",
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.event_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "event_cancelled",
      entityType: "event",
      entityId: parsed.data.event_id,
      metadata: { reason: parsed.data.reason ?? "" },
    });
    return ok({ cancelled: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function recordEventOutcome(
  workspaceId: string,
  input: RecordEventOutcomeInput,
): Promise<ActionResult<{ id: string; followUpTaskId?: string }>> {
  const parsed = recordEventOutcomeSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    const { data: existing } = await ctx.supabase
      .from("events")
      .select("id, version, status, owner_user_id")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.event_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    const isOwner = (existing.owner_user_id as string | null) === ctx.user.id;
    const privileged = ["owner", "admin", "editor", "coordinator"].includes(ctx.role);
    if (!privileged && !(ctx.role === "member" && isOwner)) {
      throw new Error("FORBIDDEN");
    }
    const { hasEntitlement } = await getEntitlementStatus(workspaceId);
    if (!hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
    if ((existing.status as string) === "completed" || (existing.status as string) === "cancelled") {
      throw new Error("VALIDATION");
    }
    let followUpTaskId: string | undefined;
    if (parsed.data.follow_up_task) {
      if (parsed.data.follow_up_task.assignee_user_id) {
        const active = await isActiveMemberId(
          ctx.supabase,
          workspaceId,
          parsed.data.follow_up_task.assignee_user_id,
        );
        if (!active) throw new Error("VALIDATION");
      }
      const { data: task, error: taskError } = await ctx.supabase
        .from("tasks")
        .insert({
          workspace_id: workspaceId,
          title: parsed.data.follow_up_task.title,
          status: "todo",
          priority: "normal",
          assignee_user_id: parsed.data.follow_up_task.assignee_user_id ?? null,
          event_id: parsed.data.event_id,
          created_by: ctx.user.id,
        })
        .select("id")
        .single();
      if (taskError || !task) throw new Error("UNKNOWN");
      followUpTaskId = task.id as string;
    }
    const { error } = await ctx.supabase
      .from("events")
      .update({
        status: "completed",
        outcome_notes: parsed.data.outcome_notes,
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.event_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "event_outcome_recorded",
      entityType: "event",
      entityId: parsed.data.event_id,
    });
    if (followUpTaskId && parsed.data.follow_up_task?.assignee_user_id) {
      await createNotification({
        workspaceId,
        recipientUserId: parsed.data.follow_up_task.assignee_user_id,
        type: "task_assigned",
        title: "Tugas tindak lanjut untuk Anda",
        body: parsed.data.follow_up_task.title,
      });
    }
    return ok({ id: parsed.data.event_id, ...(followUpTaskId ? { followUpTaskId } : {}) });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function changeEventStatus(
  workspaceId: string,
  input: ChangeEventStatusInput,
): Promise<ActionResult<{ status: string }>> {
  const parsed = changeEventStatusSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageEvents", "changeEventStatus");
    // completed HANYA via recordEventOutcome.
    if (parsed.data.to_status === "completed") throw new Error("VALIDATION");
    const { data: existing } = await ctx.supabase
      .from("events")
      .select("id, version, status")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.event_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if (!isLegalEventTransition(existing.status as never, parsed.data.to_status as never)) {
      throw new Error("VALIDATION");
    }
    const { error } = await ctx.supabase
      .from("events")
      .update({
        status: parsed.data.to_status,
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.event_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "event_status_changed",
      entityType: "event",
      entityId: parsed.data.event_id,
      metadata: { from_status: existing.status as string, to_status: parsed.data.to_status },
    });
    return ok({ status: parsed.data.to_status });
  } catch (error) {
    return failFromThrown(error);
  }
}
