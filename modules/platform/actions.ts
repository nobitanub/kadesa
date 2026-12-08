"use server";

import { requireMembership } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import { z } from "zod";
import { MODULE_CATALOG } from "./registry";

/** S-12: filter audit log divalidasi Zod (sebelumnya input mentah tanpa skema). */
const getAuditLogsSchema = z.object({
  action: z.string().trim().min(1).max(100).optional(),
  actor: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

/**
 * Aksi platform (S17 notifikasi, S19 audit log, S18/S21 modul) — Gate 3 F10/F11.
 * Penambahan minimal frontend: arsitektur §3.3 merencanakan file ini, tetapi
 * backend Gate 3 tidak menulisnya (tidak ada listNotifications/getAuditLogs
 * di gate3-backend). Semua aksi di sini hanya baca/tandai-baca; tidak ada
 * mutasi domain baru. Notifikasi hanya milik penerima sendiri (RLS 0003);
 * audit log hanya Owner/Admin/Auditor (RLS 0003).
 */

export async function getUnreadNotificationCount(
  workspaceId: string,
): Promise<ActionResult<{ unread: number }>> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { count } = await ctx.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("recipient_user_id", ctx.user.id)
      .is("read_at", null);
    return ok({ unread: count ?? 0 });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function listNotifications(
  workspaceId: string,
): Promise<
  ActionResult<
    {
      id: string;
      type: string;
      title: string;
      body: string;
      readAt: string | null;
      createdAt: string;
    }[]
  >
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data, error } = await ctx.supabase
      .from("notifications")
      .select("id, type, title, body, read_at, created_at")
      .eq("workspace_id", workspaceId)
      .eq("recipient_user_id", ctx.user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error("UNKNOWN");
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        type: r.type as string,
        title: r.title as string,
        body: (r.body as string | null) ?? "",
        readAt: (r.read_at as string | null) ?? null,
        createdAt: r.created_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function markNotificationRead(
  workspaceId: string,
  notificationId: string,
): Promise<ActionResult<{ read: boolean }>> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { error } = await ctx.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("id", notificationId)
      .eq("recipient_user_id", ctx.user.id);
    if (error) throw new Error("UNKNOWN");
    return ok({ read: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function markAllNotificationsRead(
  workspaceId: string,
): Promise<ActionResult<{ read: boolean }>> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { error } = await ctx.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("recipient_user_id", ctx.user.id)
      .is("read_at", null);
    if (error) throw new Error("UNKNOWN");
    return ok({ read: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getAuditLogs(
  workspaceId: string,
  input: z.infer<typeof getAuditLogsSchema> = {},
): Promise<
  ActionResult<
    {
      id: string;
      actorUserId: string | null;
      action: string;
      entityType: string;
      entityId: string | null;
      createdAt: string;
    }[]
  >
> {
  const parsed = getAuditLogsSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  const filter = parsed.data;
  try {
    const ctx = await requireMembership(workspaceId);
    if (!["owner", "admin", "auditor"].includes(ctx.role)) {
      return fail("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);
    }
    let query = ctx.supabase
      .from("audit_logs")
      .select("id, actor_user_id, action, entity_type, entity_id, created_at")
      .eq("workspace_id", workspaceId);
    if (filter.action) query = query.eq("action", filter.action);
    if (filter.actor) query = query.eq("actor_user_id", filter.actor);
    if (filter.from) query = query.gte("created_at", filter.from);
    if (filter.to) query = query.lte("created_at", filter.to);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(filter.limit ?? 50);
    if (error) throw new Error("UNKNOWN");
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        actorUserId: (r.actor_user_id as string | null) ?? null,
        action: r.action as string,
        entityType: r.entity_type as string,
        entityId: (r.entity_id as string | null) ?? null,
        createdAt: r.created_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Daftar modul workspace (S21 kerangka): Calon aktif, Governance terkunci. */
export async function listWorkspaceModules(
  workspaceId: string,
): Promise<
  ActionResult<{ id: string; name: string; description: string; status: string }[]>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data } = await ctx.supabase
      .from("workspace_modules")
      .select("module_key, status")
      .eq("workspace_id", workspaceId);
    const byKey = new Map<string, string>();
    for (const r of (data ?? []) as { module_key: string; status: string }[]) {
      byKey.set(r.module_key, r.status);
    }
    return ok(
      MODULE_CATALOG.map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        // Governance tanpa baris = terkunci (G3-R06); baris 'available' pun
        // tetap terkunci sampai aktivasi pasca-MVP (S22).
        status:
          m.id === "governance"
            ? "locked"
            : (byKey.get(m.id) ?? "locked"),
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}
