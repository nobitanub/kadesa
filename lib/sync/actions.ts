"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireMembership } from "@/lib/auth/context";
import { getEntitlementStatus } from "@/lib/entitlements/guard";
import { hasCapability, type Capability } from "@/lib/permissions/roles";
import { validateConflictPatch } from "@/lib/validations/sync";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  syncResolveConflictSchema,
  type SyncResolveConflictInput,
} from "@/lib/validations/sync";
import { writeAuditLog } from "@/lib/audit/write";

/**
 * Aksi sinkron (Server Actions) — §5.9 arsitektur.
 * getSyncState: pendingCount yang jujur hanya bisa dibaca client dari
 * IndexedDB; server kembalikan conflictCount + lastSyncedAt +
 * pendingCount=0 + flag clientCounted (UI menggabungkan keduanya).
 * syncResolveConflict: keep-server / keep-client / merged (server-menang
 * + salinan diawetkan, G3-R11). keep-client HANYA field konten.
 */

const ENTITY_TABLES: Record<string, string> = {
  task: "tasks",
  event: "events",
  program: "programs",
};

const CAPABILITY_PER_ENTITY: Record<string, Capability> = {
  task: "manageTasks",
  event: "manageEvents",
  program: "managePrograms",
};

export async function getSyncState(
  workspaceId: string,
): Promise<
  ActionResult<{
    lastSyncedAt: string | null;
    pendingCount: number;
    clientCounted: boolean;
    conflictCount: number;
  }>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { count } = await ctx.supabase
      .from("sync_conflicts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "open");
    const [tasks, events, programs] = await Promise.all([
      ctx.supabase.from("tasks").select("synced_at").eq("workspace_id", workspaceId).order("synced_at", { ascending: false }).limit(1),
      ctx.supabase.from("events").select("synced_at").eq("workspace_id", workspaceId).order("synced_at", { ascending: false }).limit(1),
      ctx.supabase.from("programs").select("synced_at").eq("workspace_id", workspaceId).order("synced_at", { ascending: false }).limit(1),
    ]);
    const times = [tasks.data?.[0]?.synced_at, events.data?.[0]?.synced_at, programs.data?.[0]?.synced_at]
      .filter(Boolean) as string[];
    const lastSyncedAt = times.length > 0 ? times.sort().at(-1) ?? null : null;
    return ok({
      lastSyncedAt,
      pendingCount: 0,
      clientCounted: true,
      conflictCount: count ?? 0,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getSyncConflicts(
  workspaceId: string,
): Promise<
  ActionResult<
    {
      id: string;
      entity: string;
      entityId: string;
      reason: string | null;
      clientPayload: Record<string, unknown>;
      serverSnapshot: Record<string, unknown> | null;
      createdAt: string;
    }[]
  >
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data, error } = await ctx.supabase
      .from("sync_conflicts")
      .select("id, entity, entity_id, reason, client_payload, server_snapshot, created_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "open")
      .order("created_at", { ascending: false });
    if (error) throw new Error("UNKNOWN");
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        entity: r.entity as string,
        entityId: r.entity_id as string,
        reason: (r.reason as string | null) ?? null,
        clientPayload: (r.client_payload as Record<string, unknown>) ?? {},
        serverSnapshot: (r.server_snapshot as Record<string, unknown> | null) ?? null,
        createdAt: r.created_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function syncResolveConflict(
  workspaceId: string,
  input: SyncResolveConflictInput,
): Promise<ActionResult<{ status: string }>> {
  const parsed = syncResolveConflictSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    const admin = createAdminClient();
    const { data: conflict } = await admin
      .from("sync_conflicts")
      .select("id, entity, entity_id, entity_server_id, client_payload, server_snapshot, status, created_by")
      .eq("id", parsed.data.conflict_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!conflict) throw new Error("NOT_FOUND");
    if ((conflict.status as string) !== "open") throw new Error("VALIDATION");
    // Pemilik konflik atau Owner/Admin/Editor/Coordinator.
    const isOwner = (conflict.created_by as string | null) === ctx.user.id;
    if (!isOwner && !["owner", "admin", "editor", "coordinator"].includes(ctx.role)) {
      throw new Error("FORBIDDEN");
    }
    // S-04: guard entitlement (F-08) — sebelumnya fungsi ini satu-satunya
    // jalur tulis operasional tanpa guard; langganan kedaluwarsa tetap bisa
    // menulis lewat resolusi konflik. Kapabilitas mengikuti entitas konflik.
    const capability = CAPABILITY_PER_ENTITY[conflict.entity as string];
    if (!capability || !hasCapability(ctx.role, capability)) {
      throw new Error("FORBIDDEN");
    }
    const { hasEntitlement } = await getEntitlementStatus(workspaceId);
    if (!hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
    const table = ENTITY_TABLES[conflict.entity as string];
    const resolution = parsed.data.resolution;
    const statusMap: Record<string, string> = {
      keep_server: "resolved_keep_server",
      keep_client: "resolved_keep_client",
      merged: "resolved_merged",
    };
    if (resolution !== "keep_server") {
      if (!table) throw new Error("VALIDATION");
      const payload =
        resolution === "merged"
          ? (parsed.data.merged_payload ?? {})
          : ((conflict.client_payload as Record<string, unknown>) ?? {});
      // Status/penugasan TIDAK BOLEH diubah lewat keep-client — hanya
      // field konten (status di payload konflik diabaikan). Nilai kini
      // divalidasi Zod (skema update yang sama seperti syncPush).
      const serverId = (conflict.entity_server_id as string | null) ?? (conflict.entity_id as string);
      const patch = validateConflictPatch(conflict.entity as string, payload, serverId);
      if (!patch) throw new Error("VALIDATION");
      const { data: row } = await admin
        .from(table)
        .select("id, version")
        .eq("id", serverId)
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      if (!row) throw new Error("NOT_FOUND");
      // S-11: UPDATE berfilter versi + workspace — bila baris berubah
      // sejak dibaca (0 baris terpengaruh), tolak sebagai konflik baru.
      const { data: updated, error } = await admin
        .from(table)
        .update({
          ...patch,
          version: ((row.version as number) ?? 1) + 1,
          sync_status: "synced",
          synced_at: new Date().toISOString(),
        })
        .eq("id", serverId)
        .eq("workspace_id", workspaceId)
        .eq("version", (row.version as number) ?? 1)
        .select("id");
      if (error || !updated || updated.length === 0) throw new Error("VALIDATION");
    }
    const { error } = await admin
      .from("sync_conflicts")
      .update({
        status: statusMap[resolution],
        resolved_by: ctx.user.id,
        resolved_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.conflict_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "sync_conflict_resolved",
      entityType: "sync_conflict",
      entityId: parsed.data.conflict_id,
      metadata: { resolution, entity: conflict.entity as string },
    });
    return ok({ status: statusMap[resolution] });
  } catch (error) {
    return failFromThrown(error);
  }
}
