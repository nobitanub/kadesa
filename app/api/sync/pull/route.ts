import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncPullQuerySchema } from "@/lib/validations/sync";
import { requireMembership } from "@/lib/auth/context";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getEntitlementStatus } from "@/lib/entitlements/guard";
import { resolveActiveWorkspace } from "@/lib/auth/active-workspace";

/**
 * GET /api/sync/pull — protokol §3 (Gate 2) + §5.9 (Gate 3).
 * - Auth: sesi cookie → 401 bila tidak ada; workspace aktif server-side.
 * - Watermark (updated_at, id): hanya baris dengan (updated_at, id) >
 *   watermark yang dikembalikan; `has_more` + watermark baru.
 * - Tombstone: baris `sync_tombstones` ≤30 hari (retensi Gate 2) —
 *   purge malas dijalankan di sini per workspace (LIMIT 200).
 * - Member scoping (server-side, sama seperti Server Actions).
 * - Realtime: TIDAK dipakai untuk menerapkan perubahan — hanya pemicu
 *   pull ulang (client).
 */

type Change = {
  entity_type: string;
  entity_id: string;
  operation: "upsert" | "tombstone";
  data: Record<string, unknown> | null;
  version: number;
  updated_at: string;
};

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status });
}

export async function GET(request: Request): Promise<NextResponse> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return json({ error: "UNAUTHORIZED" }, 401);
  const user = data.user;

  const resolved = await resolveActiveWorkspace(user.id);
  if (!resolved) return json({ error: "FORBIDDEN" }, 403);
  const workspaceId = resolved.workspaceId;

  const rate = await checkRateLimit(
    `sync:${user.id}`,
    RATE_LIMITS.syncPull.limit,
    RATE_LIMITS.syncPull.windowSeconds,
  );
  if (!rate.allowed) return json({ error: "RATE_LIMITED" }, 429);

  let ctx;
  try {
    ctx = await requireMembership(workspaceId);
  } catch {
    return json({ error: "FORBIDDEN" }, 403);
  }
  const { hasEntitlement } = await getEntitlementStatus(workspaceId);
  if (!hasEntitlement) return json({ error: "SUBSCRIPTION_REQUIRED" }, 402);

  const url = new URL(request.url);
  const parsed = syncPullQuerySchema.safeParse({
    since_updated_at: url.searchParams.get("since_updated_at") ?? undefined,
    since_id: url.searchParams.get("since_id") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return json({ error: "VALIDATION" }, 400);
  }
  const limit = parsed.data.limit ?? 200;
  const sinceAt = parsed.data.since_updated_at ?? null;
  const sinceId = parsed.data.since_id ?? null;

  const admin = createAdminClient();
  const now = new Date();

  // Purge malas (retensi): tombstone >30 hari, sync_operations >90 hari.
  const retentionCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const opsCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { data: oldTombstones } = await admin
    .from("sync_tombstones")
    .select("id")
    .eq("workspace_id", workspaceId)
    .lt("deleted_at", retentionCutoff)
    .limit(200);
  if (oldTombstones && oldTombstones.length > 0) {
    await admin
      .from("sync_tombstones")
      .delete()
      .in("id", oldTombstones.map((r) => r.id));
  }
  const { data: oldOps } = await admin
    .from("sync_operations")
    .select("id")
    .eq("workspace_id", workspaceId)
    .lt("created_at", opsCutoff)
    .limit(200);
  if (oldOps && oldOps.length > 0) {
    await admin
      .from("sync_operations")
      .delete()
      .in("id", oldOps.map((r) => r.id));
  }

  const isAfterWatermark = (updatedAt: string, id: string): boolean => {
    if (!sinceAt) return true;
    if (updatedAt > sinceAt) return true;
    if (updatedAt === sinceAt && sinceId) return id > sinceId;
    return false;
  };

  const changes: Change[] = [];
  const tables: { entity: string; table: string }[] = [
    { entity: "task", table: "tasks" },
    { entity: "event", table: "events" },
    { entity: "program", table: "programs" },
  ];
  for (const { entity, table } of tables) {
    let query = admin
      .from(table)
      .select("id, version, updated_at, status, created_by, assignee_user_id, owner_user_id, participants, synced_at")
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit + 1);
    if (sinceAt) query = query.gte("updated_at", sinceAt);
    const { data: rows } = await query;
    for (const row of rows ?? []) {
      const updatedAt = row.updated_at as string;
      const id = row.id as string;
      if (!isAfterWatermark(updatedAt, id)) continue;
      // Member scoping (server-side).
      if (ctx.role === "member") {
        if (entity === "task") {
          const mine =
            (row.assignee_user_id as string | null) === user.id ||
            (row.created_by as string | null) === user.id;
          if (!mine) continue;
        }
        if (entity === "event") {
          const parts = (row.participants as string[] | null) ?? [];
          if ((row.owner_user_id as string | null) !== user.id && !parts.includes(user.id)) continue;
        }
      }
      changes.push({
        entity_type: entity,
        entity_id: id,
        operation: "upsert",
        data: row as unknown as Record<string, unknown>,
        version: (row.version as number) ?? 1,
        updated_at: updatedAt,
      });
    }
  }

  // Tombstones (entity_type sesuai protokol §3).
  const { data: tombstones } = await admin
    .from("sync_tombstones")
    .select("entity, entity_id, deleted_at")
    .eq("workspace_id", workspaceId)
    .gte("deleted_at", retentionCutoff)
    .order("deleted_at", { ascending: true })
    .limit(limit + 1);
  for (const t of tombstones ?? []) {
    const deletedAt = t.deleted_at as string;
    const id = t.entity_id as string;
    if (!isAfterWatermark(deletedAt, id)) continue;
    changes.push({
      entity_type: t.entity as string,
      entity_id: id,
      operation: "tombstone",
      data: null,
      version: 0,
      updated_at: deletedAt,
    });
  }

  changes.sort((a, b) =>
    a.updated_at === b.updated_at
      ? a.entity_id.localeCompare(b.entity_id)
      : a.updated_at.localeCompare(b.updated_at),
  );
  const hasMore = changes.length > limit;
  const page = changes.slice(0, limit);
  const last = page.at(-1);
  return NextResponse.json({
    changes: page,
    watermark: last
      ? { updated_at: last.updated_at, id: last.entity_id }
      : { updated_at: sinceAt, id: sinceId },
    has_more: hasMore,
  });
}
