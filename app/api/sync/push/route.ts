import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncPushBodySchema, isSyncableOfflineEntity } from "@/lib/validations/sync";
import { requireMembership } from "@/lib/auth/context";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getEntitlementStatus } from "@/lib/entitlements/guard";
import { writeAuditLog } from "@/lib/audit/write";
import {
  createTaskSchema,
  updateTaskSchema,
  changeTaskStatusSchema,
} from "@/lib/validations/task";
import {
  createEventSchema,
  updateEventSchema,
  changeEventStatusSchema,
} from "@/lib/validations/event";
import {
  createProgramSchema,
  updateProgramSchema,
  changeProgramStatusSchema,
} from "@/lib/validations/program";
import {
  isLegalProgramTransition,
  isLegalTaskTransition,
  isLegalEventTransition,
} from "@/lib/domain/state-machines";
import { resolveActiveWorkspace } from "@/lib/auth/active-workspace";
import { hasCapability, type Capability } from "@/lib/permissions/roles";
import type {
  EventStatus,
  ProgramStatus,
  TaskStatus,
} from "@/modules/candidate/types";
import type { SyncOpInput } from "@/lib/validations/sync";

/**
 * POST /api/sync/push — protokol §2 (Gate 2) + §5.9 (Gate 3).
 * - Auth: sesi cookie → 401 bila tidak ada; workspace aktif server-side.
 * - Batas: ≤50 op, ≤1 MB; hasil per-op 207 multi-status.
 * - Idempotensi: `sync_operations (workspace_id, client_op_id)` unique.
 * - Optimistic concurrency: base_version ≠ version server → conflicted,
 *   konflik terbuka ditulis ke `sync_conflicts`.
 * - document_meta / vision_mission_item / candidate_profile ditolak
 *   `rejected/not_syncable_offline` (G3-R10).
 * - Per-op hasil: applied (server_id, server_version) / conflicted /
 *   rejected (reason).
 */

const TABLE: Record<string, string> = {
  task: "tasks",
  event: "events",
  program: "programs",
};

const CAPABILITY: Record<string, Capability> = {
  task: "manageTasks",
  event: "manageEvents",
  program: "managePrograms",
};

const CREATE_SCHEMA: Record<string, unknown> = {
  task: createTaskSchema,
  event: createEventSchema,
  program: createProgramSchema,
};

const UPDATE_SCHEMA: Record<string, unknown> = {
  task: updateTaskSchema,
  event: updateEventSchema,
  program: updateProgramSchema,
};

const STATUS_SCHEMA: Record<string, unknown> = {
  task: changeTaskStatusSchema,
  event: changeEventStatusSchema,
  program: changeProgramStatusSchema,
};

const CAN_TRANSITION: Record<string, (from: string, to: string) => boolean> = {
  task: (from, to) => isLegalTaskTransition(from as TaskStatus, to as TaskStatus),
  event: (from, to) => isLegalEventTransition(from as EventStatus, to as EventStatus),
  program: (from, to) => isLegalProgramTransition(from as ProgramStatus, to as ProgramStatus),
};

const MAX_BODY_BYTES = 1_000_000;

type OpOutcome = {
  op_id: string;
  status: "applied" | "conflicted" | "rejected";
  server_id?: string;
  server_version?: number;
  reason?: string;
  conflict_id?: string;
};

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status });
}

export async function POST(request: Request): Promise<NextResponse> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return json({ error: "UNAUTHORIZED" }, 401);
  const user = data.user;

  // Batas ukuran body (≤1 MB) sebelum parse.
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(raw);
  } catch {
    return json({ error: "VALIDATION" }, 400);
  }
  const parsed = syncPushBodySchema.safeParse(parsedBody);
  if (!parsed.success) {
    return json(
      { error: "VALIDATION", details: parsed.error.flatten().fieldErrors },
      400,
    );
  }

  // Workspace aktif server-side (tidak pernah dari payload).
  const resolved = await resolveActiveWorkspace(user.id);
  if (!resolved) return json({ error: "FORBIDDEN" }, 403);
  const workspaceId = resolved.workspaceId;

  const rate = await checkRateLimit(
    `sync:${user.id}`,
    RATE_LIMITS.syncPush.limit,
    RATE_LIMITS.syncPush.windowSeconds,
  );
  if (!rate.allowed) {
    return json({ error: "RATE_LIMITED" }, 429);
  }

  let ctx;
  try {
    ctx = await requireMembership(workspaceId);
  } catch {
    return json({ error: "FORBIDDEN" }, 403);
  }
  const { hasEntitlement } = await getEntitlementStatus(workspaceId);
  if (!hasEntitlement) {
    return json({ error: "SUBSCRIPTION_REQUIRED" }, 402);
  }

  const results: OpOutcome[] = [];
  const localIdMap: Record<string, string> = {};
  for (const op of parsed.data.ops) {
    const outcome = await processOp(workspaceId, ctx.user.id, ctx.role, op);
    results.push(outcome);
    if (outcome.server_id) {
      localIdMap[op.entity_local_id] = outcome.server_id;
    }
  }
  return NextResponse.json(
    { results, local_id_map: localIdMap },
    { status: 207 },
  );
}


/**
 * S-11: UPDATE versi-optimistis — filter `.eq("version", expected)` +
 * `.eq("workspace_id", ...)` menutup TOCTOU check-then-act: dua push
 * dengan base_version sama tidak lagi sama-sama teraplikasi; yang kalah
 * mendapat 0 baris terpengaruh → conflicted/version_mismatch.
 */
async function updateVersioned(
  admin: ReturnType<typeof createAdminClient>,
  table: string,
  serverId: string,
  workspaceId: string,
  expectedVersion: number,
  patch: Record<string, unknown>,
): Promise<boolean> {
  const { data, error } = await admin
    .from(table)
    .update(patch)
    .eq("id", serverId)
    .eq("workspace_id", workspaceId)
    .eq("version", expectedVersion)
    .select("id");
  return !error && !!data && data.length > 0;
}

async function versionConflict(
  admin: ReturnType<typeof createAdminClient>,
  workspaceId: string,
  userId: string,
  op: SyncOpInput,
  serverId: string,
  row: Record<string, unknown>,
): Promise<OpOutcome> {
  const conflict = await openConflict(admin, workspaceId, userId, op, serverId, row, "version_mismatch");
  const outcome: OpOutcome = {
    op_id: op.op_id,
    status: "conflicted",
    reason: "version_mismatch",
    conflict_id: conflict,
    server_version: row.version as number,
  };
  await recordOp(admin, workspaceId, op, outcome, serverId);
  return outcome;
}

async function recordOp(
  admin: ReturnType<typeof createAdminClient>,
  workspaceId: string,
  op: SyncOpInput,
  outcome: OpOutcome,
  entityServerId: string | null,
): Promise<void> {
  await admin.from("sync_operations").upsert(
    {
      workspace_id: workspaceId,
      client_op_id: op.op_id,
      entity_type: op.entity_type,
      entity_local_id: op.entity_local_id,
      entity_server_id: entityServerId,
      operation: op.operation,
      status: outcome.status === "applied" ? "applied" : outcome.status,
      result_detail: {
        server_id: outcome.server_id ?? null,
        server_version: outcome.server_version ?? null,
        reason: outcome.reason ?? null,
        conflict_id: outcome.conflict_id ?? null,
      },
    },
    { onConflict: "workspace_id,client_op_id" },
  );
}

async function processOp(
  workspaceId: string,
  userId: string,
  role: string,
  op: SyncOpInput,
): Promise<OpOutcome> {
  const admin = createAdminClient();
  const reject = async (reason: string): Promise<OpOutcome> => {
    const outcome: OpOutcome = { op_id: op.op_id, status: "rejected", reason };
    await recordOp(admin, workspaceId, op, outcome, op.entity_server_id ?? null);
    return outcome;
  };

  // Idempotensi: op sudah pernah diproses → kembalikan hasil tersimpan.
  const { data: existing } = await admin
    .from("sync_operations")
    .select("status, result_detail, entity_server_id")
    .eq("workspace_id", workspaceId)
    .eq("client_op_id", op.op_id)
    .maybeSingle();
  if (existing) {
    const detail = (existing.result_detail as Record<string, unknown>) ?? {};
    return {
      op_id: op.op_id,
      status:
        existing.status === "applied"
          ? "applied"
          : existing.status === "conflicted"
            ? "conflicted"
            : "rejected",
      server_id: (detail.server_id as string | undefined) ?? (existing.entity_server_id as string | undefined),
      server_version: (detail.server_version as number | undefined) ?? undefined,
      reason: (detail.reason as string | undefined) ?? undefined,
      conflict_id: (detail.conflict_id as string | undefined) ?? undefined,
    };
  }

  if (!isSyncableOfflineEntity(op.entity_type)) {
    return reject("not_syncable_offline");
  }

  // Peran: capability per entitas; Member tugas hanya milik sendiri.
  const capability = CAPABILITY[op.entity_type];
  if (!hasCapability(role as Parameters<typeof hasCapability>[0], capability)) {
    return reject("forbidden");
  }

  try {
    const table = TABLE[op.entity_type];
    const payload = (op.payload ?? {}) as Record<string, unknown>;
    const now = new Date().toISOString();

    // --- CREATE -------------------------------------------------------
    if (op.operation === "create") {
      const schema = CREATE_SCHEMA[op.entity_type] as { safeParse: (v: unknown) => { success: boolean; data?: Record<string, unknown>; error?: { flatten: () => { fieldErrors: unknown } } } };
      const validated = schema.safeParse(payload);
      if (!validated.success || !validated.data) {
        return reject("validation_failed");
      }
      const data = { ...validated.data };
      if (op.entity_type === "task" && role === "member") {
        if (data.assignee_user_id !== userId) return reject("forbidden");
      }
      if (op.entity_type === "event" && role === "member") {
        const parts = Array.isArray(data.participants) ? data.participants : [];
        if (!parts.includes(userId)) data.participants = [userId, ...parts];
      }
      const { data: inserted, error } = await admin
        .from(table)
        .insert({
          ...data,
          workspace_id: workspaceId,
          created_by: userId,
          status: data.status ?? (op.entity_type === "program" ? "active" : "todo"),
          version: 1,
          sync_status: "synced",
          synced_at: now,
        })
        .select("id, version")
        .single();
      if (error || !inserted) return reject("apply_failed");
      const outcome: OpOutcome = {
        op_id: op.op_id,
        status: "applied",
        server_id: inserted.id as string,
        server_version: inserted.version as number,
      };
      await recordOp(admin, workspaceId, op, outcome, inserted.id as string);
      return outcome;
    }

    // --- Operasi pada baris yang sudah ada -----------------------------
    const serverId = op.entity_server_id;
    if (!serverId) return reject("missing_server_id");
    const { data: row } = await admin
      .from(table)
      .select("id, version, status, created_by, assignee_user_id, owner_user_id, participants")
      .eq("id", serverId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!row) return reject("not_found");
    if (op.entity_type === "task" && role === "member") {
      const mine =
        (row.assignee_user_id as string | null) === userId ||
        (row.created_by as string | null) === userId;
      if (!mine) return reject("forbidden");
    }
    if (op.entity_type === "event" && role === "member") {
      const parts = (row.participants as string[] | null) ?? [];
      if ((row.owner_user_id as string | null) !== userId && !parts.includes(userId)) {
        return reject("forbidden");
      }
    }
    // Optimistic concurrency.
    if (op.base_version != null && (row.version as number) !== op.base_version) {
      const conflict = await openConflict(
        admin,
        workspaceId,
        userId,
        op,
        serverId,
        row,
        "version_mismatch",
      );
      const outcome: OpOutcome = {
        op_id: op.op_id,
        status: "conflicted",
        reason: "version_mismatch",
        conflict_id: conflict,
        server_version: row.version as number,
      };
      await recordOp(admin, workspaceId, op, outcome, serverId);
      return outcome;
    }

    const nextVersion = ((row.version as number) ?? 1) + 1;

    if (op.operation === "change_status") {
      const schema = STATUS_SCHEMA[op.entity_type] as { safeParse: (v: unknown) => { success: boolean; data?: { to_status: string } } };
      const validated = schema.safeParse({
        [`${op.entity_type}_id`]: serverId,
        to_status: payload.status ?? payload.to_status,
      });
      if (!validated.success || !validated.data) return reject("validation_failed");
      const to = validated.data.to_status;
      if (!CAN_TRANSITION[op.entity_type](row.status as string, to)) {
        const conflict = await openConflict(admin, workspaceId, userId, op, serverId, row, "forbidden_transition");
        const outcome: OpOutcome = {
          op_id: op.op_id,
          status: "conflicted",
          reason: "forbidden_transition",
          conflict_id: conflict,
          server_version: row.version as number,
        };
        await recordOp(admin, workspaceId, op, outcome, serverId);
        return outcome;
      }
      const applied = await updateVersioned(admin, table, serverId, workspaceId, (row.version as number) ?? 1, {
        status: to,
        version: nextVersion,
        sync_status: "synced",
        synced_at: now,
      });
      if (!applied) {
        return versionConflict(admin, workspaceId, userId, op, serverId, row);
      }
      const outcome: OpOutcome = { op_id: op.op_id, status: "applied", server_id: serverId, server_version: nextVersion };
      await recordOp(admin, workspaceId, op, outcome, serverId);
      return outcome;
    }

    if (op.operation === "cancel") {
      const target = op.entity_type === "program" ? null : "cancelled";
      if (!target || !CAN_TRANSITION[op.entity_type](row.status as string, target)) {
        return reject("forbidden_transition");
      }
      const applied = await updateVersioned(admin, table, serverId, workspaceId, (row.version as number) ?? 1, {
        status: target,
        version: nextVersion,
        sync_status: "synced",
        synced_at: now,
      });
      if (!applied) {
        return versionConflict(admin, workspaceId, userId, op, serverId, row);
      }
      const outcome: OpOutcome = { op_id: op.op_id, status: "applied", server_id: serverId, server_version: nextVersion };
      await recordOp(admin, workspaceId, op, outcome, serverId);
      return outcome;
    }

    if (op.operation === "archive") {
      if (op.entity_type !== "program") return reject("forbidden_transition");
      if (!CAN_TRANSITION.program(row.status as string, "archived")) return reject("forbidden_transition");
      const applied = await updateVersioned(admin, table, serverId, workspaceId, (row.version as number) ?? 1, {
        status: "archived",
        version: nextVersion,
        sync_status: "synced",
        synced_at: now,
      });
      if (!applied) {
        return versionConflict(admin, workspaceId, userId, op, serverId, row);
      }
      const outcome: OpOutcome = { op_id: op.op_id, status: "applied", server_id: serverId, server_version: nextVersion };
      await recordOp(admin, workspaceId, op, outcome, serverId);
      return outcome;
    }

    if (op.operation === "update") {
      const schema = UPDATE_SCHEMA[op.entity_type] as { safeParse: (v: unknown) => { success: boolean; data?: Record<string, unknown> } };
      const validated = schema.safeParse({ ...payload, [`${op.entity_type}_id`]: serverId });
      if (!validated.success || !validated.data) return reject("validation_failed");
      const { [`${op.entity_type}_id`]: _id, ...patch } = validated.data as Record<string, unknown>;
      void _id;
      // Member tidak boleh mengubah penugasan/status lewat update.
      if (role === "member") {
        delete patch.assignee_user_id;
        delete patch.status;
      }
      if (Object.keys(patch).length === 0) return reject("validation_failed");
      const applied = await updateVersioned(admin, table, serverId, workspaceId, (row.version as number) ?? 1, {
        ...patch,
        version: nextVersion,
        sync_status: "synced",
        synced_at: now,
      });
      if (!applied) {
        return versionConflict(admin, workspaceId, userId, op, serverId, row);
      }
      const outcome: OpOutcome = { op_id: op.op_id, status: "applied", server_id: serverId, server_version: nextVersion };
      await recordOp(admin, workspaceId, op, outcome, serverId);
      await writeAuditLog({
        workspaceId,
        actorUserId: userId,
        action: "sync_op_applied",
        entityType: op.entity_type,
        entityId: serverId,
        metadata: { op_id: op.op_id, operation: op.operation },
      });
      return outcome;
    }

    return reject("unsupported_operation");
  } catch {
    return reject("apply_failed");
  }
}

async function openConflict(
  admin: ReturnType<typeof createAdminClient>,
  workspaceId: string,
  userId: string,
  op: SyncOpInput,
  serverId: string,
  row: Record<string, unknown>,
  reason: string,
): Promise<string> {
  const { data: existing } = await admin
    .from("sync_conflicts")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("entity", op.entity_type)
    .eq("entity_id", serverId)
    .eq("status", "open")
    .maybeSingle();
  if (existing) return existing.id as string;
  const { data } = await admin
    .from("sync_conflicts")
    .insert({
      workspace_id: workspaceId,
      entity: op.entity_type,
      entity_id: serverId,
      entity_server_id: serverId,
      client_payload: op.payload ?? {},
      server_snapshot: row,
      reason,
      status: "open",
      created_by: userId,
    })
    .select("id")
    .single();
  return (data?.id as string | undefined) ?? "";
}
