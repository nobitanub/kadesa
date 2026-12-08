"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  deleteVisionMissionItemSchema,
  publishCandidateProfileSchema,
  publishVisionMissionItemSchema,
  reorderVisionMissionItemSchema,
  updateCandidateProfileSchema,
  upsertVisionMissionItemSchema,
  type DeleteVisionMissionItemInput,
  type PublishCandidateProfileInput,
  type PublishVisionMissionItemInput,
  type ReorderVisionMissionItemInput,
  type UpdateCandidateProfileInput,
  type UpsertVisionMissionItemInput,
} from "@/lib/validations/candidate";
import { toSlug } from "@/lib/slug";
import { getEntitlementStatus } from "@/lib/entitlements/guard";
import { writeAuditLog } from "@/lib/audit/write";
import { requireWriteContext } from "./helpers";

/**
 * Profil calon + visi-misi (S05, S06) — §5.3 arsitektur.
 * Setup-allowlist: update draf profil/visi-misi boleh tanpa entitlement;
 * publish butuh entitlement. Edit profil/baris `published` → kembali
 * `draft` (hanya baris itu). Slug tabrakan → akhiran -2/-3… (maks 5).
 */

async function uniqueCandidateSlug(
  supabase: Awaited<ReturnType<typeof createClient>>,
  base: string,
  currentId?: string,
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const { data } = await supabase
      .from("candidate_profiles")
      .select("id")
      .eq("public_slug", slug)
      .maybeSingle();
    if (!data || (currentId && (data.id as string) === currentId)) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function getCandidateProfile(
  workspaceId: string,
): Promise<
  ActionResult<{
    id: string;
    publicName: string;
    biography: string;
    publicEmail: string | null;
    publicPhone: string | null;
    publicSlug: string;
    publicationStatus: string;
    publishedAt: string | null;
  } | null>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data } = await ctx.supabase
      .from("candidate_profiles")
      .select("id, public_name, biography, public_email, public_phone, public_slug, publication_status, published_at")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!data) return ok(null);
    return ok({
      id: data.id as string,
      publicName: data.public_name as string,
      biography: data.biography as string,
      publicEmail: (data.public_email as string | null) ?? null,
      publicPhone: (data.public_phone as string | null) ?? null,
      publicSlug: data.public_slug as string,
      publicationStatus: data.publication_status as string,
      publishedAt: (data.published_at as string | null) ?? null,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function updateCandidateProfile(
  workspaceId: string,
  input: UpdateCandidateProfileInput,
): Promise<ActionResult<{ id: string; publicationStatus: string }>> {
  const parsed = updateCandidateProfileSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    // Owner/Admin/Editor; setup-allowlist (draf) — tanpa entitlement.
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "updateCandidateProfile");
    // Kapabilitas profil = publish/edit profil (Owner/Admin/Editor): cek
    // lewat membership role langsung karena capability 'manageDocuments'
    // terlalu luas — Owner/Admin/Editor saja.
    if (!["owner", "admin", "editor"].includes(ctx.role)) {
      throw new Error("FORBIDDEN");
    }
    const supabase = ctx.supabase;
    const { data: existing } = await supabase
      .from("candidate_profiles")
      .select("id, public_slug, slug_is_manual, publication_status, version")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    const manualSlug = parsed.data.public_slug;
    const baseSlug = manualSlug ?? toSlug(parsed.data.public_name, "calon");
    const slug = await uniqueCandidateSlug(
      supabase,
      baseSlug,
      existing?.id as string | undefined,
    );
    const patch = {
      public_name: parsed.data.public_name,
      biography: parsed.data.biography,
      public_email: parsed.data.public_email ?? null,
      public_phone: parsed.data.public_phone ?? null,
      public_slug: slug,
      slug_is_manual: Boolean(manualSlug),
      // Edit profil published → kembali draft (hanya profil itu).
      publication_status: "draft",
      published_at: null,
      version: ((existing?.version as number | undefined) ?? 0) + 1,
      sync_status: "synced",
      synced_at: new Date().toISOString(),
    };
    let id: string;
    if (existing) {
      const { error } = await supabase
        .from("candidate_profiles")
        .update(patch)
        .eq("id", existing.id as string);
      if (error) throw new Error("UNKNOWN");
      id = existing.id as string;
    } else {
      const { data, error } = await supabase
        .from("candidate_profiles")
        .insert({ workspace_id: workspaceId, ...patch, version: 1 })
        .select("id")
        .single();
      if (error || !data) throw new Error("UNKNOWN");
      id = data.id as string;
    }
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "profile_updated",
      entityType: "candidate_profile",
      entityId: id,
    });
    revalidatePath("/profil");
    return ok({ id, publicationStatus: "draft" });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function publishCandidateProfile(
  workspaceId: string,
  input: PublishCandidateProfileInput,
): Promise<ActionResult<{ publicationStatus: string; publishedAt: string }>> {
  const parsed = publishCandidateProfileSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    // Publish = Owner/Admin saja + entitlement (BUKAN setup-allowlist).
    const ctx = await requireMembership(workspaceId, "publish");
    const { hasEntitlement } = await getEntitlementStatus(workspaceId);
    if (!hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
    const { data: profile } = await ctx.supabase
      .from("candidate_profiles")
      .select("id, public_name, biography, version")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!profile) throw new Error("NOT_FOUND");
    if (!(profile.public_name as string) || !(profile.biography as string)) {
      throw new Error("VALIDATION");
    }
    const publishedAt = new Date().toISOString();
    const { error } = await ctx.supabase
      .from("candidate_profiles")
      .update({
        publication_status: "published",
        published_at: publishedAt,
        version: ((profile.version as number) ?? 1) + 1,
        sync_status: "synced",
        synced_at: publishedAt,
      })
      .eq("id", profile.id as string);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "profile_published",
      entityType: "candidate_profile",
      entityId: profile.id as string,
    });
    revalidatePath("/profil");
    return ok({ publicationStatus: "published", publishedAt });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function listVisionMissionItems(
  workspaceId: string,
): Promise<
  ActionResult<
    {
      id: string;
      kind: string;
      title: string;
      body: string;
      sortOrder: number;
      status: string;
      publishedAt: string | null;
    }[]
  >
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data } = await ctx.supabase
      .from("vision_mission_items")
      .select("id, kind, title, body, sort_order, status, published_at")
      .eq("workspace_id", workspaceId)
      .order("sort_order", { ascending: true });
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        kind: r.kind as string,
        title: r.title as string,
        body: r.body as string,
        sortOrder: r.sort_order as number,
        status: r.status as string,
        publishedAt: (r.published_at as string | null) ?? null,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function upsertVisionMissionItem(
  workspaceId: string,
  input: UpsertVisionMissionItemInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = upsertVisionMissionItemSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "upsertVisionMissionItem");
    if (!["owner", "admin", "editor"].includes(ctx.role)) {
      throw new Error("FORBIDDEN");
    }
    const supabase = ctx.supabase;
    if (parsed.data.id) {
      const { data: existing } = await supabase
        .from("vision_mission_items")
        .select("id, version")
        .eq("id", parsed.data.id)
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      if (!existing) throw new Error("NOT_FOUND");
      const { error } = await supabase
        .from("vision_mission_items")
        .update({
          title: parsed.data.title,
          body: parsed.data.body,
          status: "draft",
          published_at: null,
          version: ((existing.version as number) ?? 1) + 1,
          sync_status: "synced",
          synced_at: new Date().toISOString(),
        })
        .eq("id", parsed.data.id);
      if (error) throw new Error("UNKNOWN");
      await writeAuditLog({
        workspaceId,
        actorUserId: ctx.user.id,
        action: "vision_mission_updated",
        entityType: "vision_mission_item",
        entityId: parsed.data.id,
      });
      return ok({ id: parsed.data.id });
    }
    const { data: maxRow } = await supabase
      .from("vision_mission_items")
      .select("sort_order")
      .eq("workspace_id", workspaceId)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const sortOrder = ((maxRow?.sort_order as number | undefined) ?? -1) + 1;
    const { data, error } = await supabase
      .from("vision_mission_items")
      .insert({
        workspace_id: workspaceId,
        kind: parsed.data.kind,
        title: parsed.data.title,
        body: parsed.data.body,
        sort_order: sortOrder,
        status: "draft",
      })
      .select("id")
      .single();
    if (error || !data) {
      // Visi kedua → CONFLICT (partial unique index T-2).
      if ((error as { code?: string } | null)?.code === "23505") {
        throw new Error("CONFLICT");
      }
      throw new Error("UNKNOWN");
    }
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "vision_mission_updated",
      entityType: "vision_mission_item",
      entityId: data.id as string,
    });
    return ok({ id: data.id as string });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function publishVisionMissionItem(
  workspaceId: string,
  input: PublishVisionMissionItemInput,
): Promise<ActionResult<{ publishedCount: number }>> {
  const parsed = publishVisionMissionItemSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "publish");
    const { hasEntitlement } = await getEntitlementStatus(workspaceId);
    if (!hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
    const supabase = ctx.supabase;
    let query = supabase
      .from("vision_mission_items")
      .select("id, kind, body, status")
      .eq("workspace_id", workspaceId)
      .eq("status", "draft");
    if (parsed.data.scope === "item") {
      query = query.eq("id", parsed.data.item_id);
    }
    const { data } = await query;
    const items = data ?? [];
    // Terbit visi kosong ditolak; draf kosong boleh disimpan (bukan di sini).
    if (items.some((i) => (i.kind as string) === "vision" && !(i.body as string)?.trim())) {
      throw new Error("VALIDATION");
    }
    const publishedAt = new Date().toISOString();
    let publishedCount = 0;
    for (const item of items) {
      const { error } = await supabase
        .from("vision_mission_items")
        .update({ status: "published", published_at: publishedAt })
        .eq("id", item.id as string);
      if (!error) publishedCount += 1;
    }
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "vision_mission_published",
      entityType: "vision_mission_item",
      metadata: { published_count: publishedCount, scope: parsed.data.scope },
    });
    return ok({ publishedCount });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function reorderVisionMissionItems(
  workspaceId: string,
  input: ReorderVisionMissionItemInput,
): Promise<ActionResult<{ reordered: boolean }>> {
  const parsed = reorderVisionMissionItemSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "reorderVisionMissionItems");
    if (!["owner", "admin", "editor"].includes(ctx.role)) {
      throw new Error("FORBIDDEN");
    }
    const supabase = ctx.supabase;
    const { data } = await supabase
      .from("vision_mission_items")
      .select("id, sort_order")
      .eq("workspace_id", workspaceId)
      .order("sort_order", { ascending: true });
    const rows = (data ?? []) as { id: string; sort_order: number }[];
    const idx = rows.findIndex((r) => r.id === parsed.data.item_id);
    if (idx < 0) throw new Error("NOT_FOUND");
    const swapIdx = parsed.data.direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= rows.length) throw new Error("VALIDATION");
    const a = rows[idx];
    const b = rows[swapIdx];
    await supabase.from("vision_mission_items").update({ sort_order: b.sort_order }).eq("id", a.id);
    await supabase.from("vision_mission_items").update({ sort_order: a.sort_order }).eq("id", b.id);
    return ok({ reordered: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function deleteVisionMissionItem(
  workspaceId: string,
  input: DeleteVisionMissionItemInput,
): Promise<ActionResult<{ deleted: boolean }>> {
  const parsed = deleteVisionMissionItemSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "deleteVisionMissionItem");
    if (!["owner", "admin", "editor"].includes(ctx.role)) {
      throw new Error("FORBIDDEN");
    }
    const supabase = ctx.supabase;
    const { data: item } = await supabase
      .from("vision_mission_items")
      .select("id, kind")
      .eq("id", parsed.data.item_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!item) throw new Error("NOT_FOUND");
    // Guard minimal 1 misi: hapus misi terakhir → CONFLICT. Hapus visi boleh.
    if ((item.kind as string) === "mission") {
      const { count } = await supabase
        .from("vision_mission_items")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId)
        .eq("kind", "mission");
      if ((count ?? 0) <= 1) throw new Error("CONFLICT");
    }
    const { error } = await supabase
      .from("vision_mission_items")
      .delete()
      .eq("id", parsed.data.item_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "vision_mission_deleted",
      entityType: "vision_mission_item",
      entityId: parsed.data.item_id,
      metadata: { kind: item.kind as string },
    });
    return ok({ deleted: true });
  } catch (error) {
    return failFromThrown(error);
  }
}
