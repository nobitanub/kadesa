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
  archiveProgramSchema,
  changeProgramStatusSchema,
  createProgramSchema,
  listProgramsSchema,
  updateProgramSchema,
  type ArchiveProgramInput,
  type ChangeProgramStatusInput,
  type CreateProgramInput,
  type ListProgramsInput,
  type UpdateProgramInput,
} from "@/lib/validations/program";
import { isLegalProgramTransition } from "@/lib/domain/state-machines";
import { programProgress } from "@/modules/candidate/types";
import { writeAuditLog } from "@/lib/audit/write";
import { isActiveMemberId, requireWriteContext } from "./helpers";

/**
 * Program (S07, S08) — §5.4 arsitektur.
 * Member boleh baca daftar (G2-Q13). Progres = selesai ÷ bukan-dibatalkan.
 * Transisi mundur completed→active ditolak (G3-R24).
 */

export async function listPrograms(
  workspaceId: string,
  input: ListProgramsInput = {},
): Promise<
  ActionResult<
    {
      id: string;
      title: string;
      category: string;
      status: string;
      progress: number;
      taskCount: number;
      taskDoneCount: number;
    }[]
  >
> {
  const parsed = listProgramsSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    let query = ctx.supabase
      .from("programs")
      .select("id, title, category, status")
      .eq("workspace_id", workspaceId);
    const status = parsed.data.status;
    if (status === "active-except-archived") {
      query = query.neq("status", "archived");
    } else if (status) {
      query = query.eq("status", status);
    }
    if (parsed.data.category) query = query.eq("category", parsed.data.category);
    if (parsed.data.q) query = query.ilike("title", `%${escapeIlikePattern(parsed.data.q)}%`);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(parsed.data.limit ?? 20);
    if (error) throw new Error("UNKNOWN");
    const rows = data ?? [];
    const programIds = rows.map((r) => r.id as string);
    const { data: tasks } =
      programIds.length > 0
        ? await ctx.supabase
            .from("tasks")
            .select("program_id, status")
            .eq("workspace_id", workspaceId)
            .in("program_id", programIds)
        : { data: [] as { program_id: string; status: string }[] | null };
    const byProgram = new Map<string, { total: number; done: number }>();
    for (const t of (tasks ?? []) as { program_id: string; status: string }[]) {
      const entry = byProgram.get(t.program_id) ?? { total: 0, done: 0 };
      if (t.status !== "cancelled") {
        entry.total += 1;
        if (t.status === "done") entry.done += 1;
      }
      byProgram.set(t.program_id, entry);
    }
    return ok(
      rows.map((r) => {
        const counts = byProgram.get(r.id as string) ?? { total: 0, done: 0 };
        return {
          id: r.id as string,
          title: r.title as string,
          category: r.category as string,
          status: r.status as string,
          progress: programProgress(counts.done, counts.total),
          taskCount: counts.total,
          taskDoneCount: counts.done,
        };
      }),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getProgramDetail(
  workspaceId: string,
  programId: string,
): Promise<
  ActionResult<{
    id: string;
    title: string;
    description: string;
    category: string;
    status: string;
    ownerUserId: string | null;
    startDate: string | null;
    endDate: string | null;
    progress: number;
    taskCount: number;
    taskDoneCount: number;
  }>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data, error } = await ctx.supabase
      .from("programs")
      .select("id, title, description, category, status, owner_user_id, start_date, end_date")
      .eq("workspace_id", workspaceId)
      .eq("id", programId)
      .maybeSingle();
    if (error || !data) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    const { data: tasks } = await ctx.supabase
      .from("tasks")
      .select("status")
      .eq("workspace_id", workspaceId)
      .eq("program_id", programId);
    const notCancelled = (tasks ?? []).filter((t) => (t.status as string) !== "cancelled");
    const done = notCancelled.filter((t) => (t.status as string) === "done").length;
    return ok({
      id: data.id as string,
      title: data.title as string,
      description: data.description as string,
      category: data.category as string,
      status: data.status as string,
      ownerUserId: (data.owner_user_id as string | null) ?? null,
      startDate: (data.start_date as string | null) ?? null,
      endDate: (data.end_date as string | null) ?? null,
      progress: programProgress(done, notCancelled.length),
      taskCount: notCancelled.length,
      taskDoneCount: done,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function createProgram(
  workspaceId: string,
  input: CreateProgramInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createProgramSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "managePrograms", "createProgram");
    if (parsed.data.owner_user_id) {
      const active = await isActiveMemberId(ctx.supabase, workspaceId, parsed.data.owner_user_id);
      if (!active) throw new Error("VALIDATION");
    }
    const { data, error } = await ctx.supabase
      .from("programs")
      .insert({
        workspace_id: workspaceId,
        title: parsed.data.title,
        description: parsed.data.description ?? "",
        category: parsed.data.category,
        status: "idea",
        owner_user_id: parsed.data.owner_user_id ?? null,
        start_date: parsed.data.start_date ?? null,
        end_date: parsed.data.end_date ?? null,
        is_seed: false,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "program_created",
      entityType: "program",
      entityId: data.id as string,
      metadata: { title: parsed.data.title },
    });
    revalidatePath("/program");
    return ok({ id: data.id as string });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function updateProgram(
  workspaceId: string,
  input: UpdateProgramInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = updateProgramSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "managePrograms", "updateProgram");
    const { data: existing } = await ctx.supabase
      .from("programs")
      .select("id, version, status")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.program_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if ((existing.status as string) === "archived") throw new Error("VALIDATION");
    if (parsed.data.owner_user_id) {
      const active = await isActiveMemberId(ctx.supabase, workspaceId, parsed.data.owner_user_id);
      if (!active) throw new Error("VALIDATION");
    }
    const patch: Record<string, unknown> = {
      version: ((existing.version as number) ?? 1) + 1,
      sync_status: "synced",
      synced_at: new Date().toISOString(),
    };
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.category !== undefined) patch.category = parsed.data.category;
    if (parsed.data.owner_user_id !== undefined) patch.owner_user_id = parsed.data.owner_user_id;
    if (parsed.data.start_date !== undefined) patch.start_date = parsed.data.start_date;
    if (parsed.data.end_date !== undefined) patch.end_date = parsed.data.end_date;
    const { error } = await ctx.supabase
      .from("programs")
      .update(patch)
      .eq("id", parsed.data.program_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "program_updated",
      entityType: "program",
      entityId: parsed.data.program_id,
    });
    return ok({ id: parsed.data.program_id });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function changeProgramStatus(
  workspaceId: string,
  input: ChangeProgramStatusInput,
): Promise<ActionResult<{ status: string }>> {
  const parsed = changeProgramStatusSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "managePrograms", "changeProgramStatus");
    const { data: existing } = await ctx.supabase
      .from("programs")
      .select("id, version, status")
      .eq("workspace_id", workspaceId)
      .eq("id", parsed.data.program_id)
      .maybeSingle();
    if (!existing) throw new Error("NOT_FOUND");
    if (
      !isLegalProgramTransition(
        existing.status as never,
        parsed.data.to_status as never,
      )
    ) {
      throw new Error("VALIDATION");
    }
    const { error } = await ctx.supabase
      .from("programs")
      .update({
        status: parsed.data.to_status,
        version: ((existing.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.program_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "program_status_changed",
      entityType: "program",
      entityId: parsed.data.program_id,
      metadata: { from_status: existing.status as string, to_status: parsed.data.to_status },
    });
    return ok({ status: parsed.data.to_status });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function archiveProgram(
  workspaceId: string,
  input: ArchiveProgramInput,
): Promise<ActionResult<{ archived: boolean }>> {
  const parsed = archiveProgramSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  const result = await changeProgramStatus(workspaceId, {
    program_id: parsed.data.program_id,
    to_status: "archived",
  });
  if (!result.ok) return result as ActionResult<{ archived: boolean }>;
  // Audit sudah ditulis changeProgramStatus (program_status_changed → archived).
  return ok({ archived: true });
}
