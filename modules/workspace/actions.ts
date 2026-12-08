"use server";

import { randomBytes, createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAal2, requireUser } from "@/lib/auth/session";
import { requireMembership } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  createWorkspaceSchema,
  invitationIdSchema,
  inviteMemberSchema,
  reactivateMemberSchema,
  setActiveWorkspaceSchema,
  suspendMemberSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  updateWorkspaceSettingsSchema,
  type CreateWorkspaceInput,
  type InvitationIdInput,
  type InviteMemberInput,
  type ReactivateMemberInput,
  type SetActiveWorkspaceInput,
  type SuspendMemberInput,
  type TransferOwnershipInput,
  type UpdateMemberRoleInput,
  type UpdateWorkspaceSettingsInput,
} from "@/lib/validations/workspace";
import { type Role } from "@/lib/permissions/roles";
import { toWorkspaceSlug } from "./slug";
import type { DashboardSummary, MyWorkspace } from "./types";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { env } from "@/lib/env";
import { writeAuditLog } from "@/lib/audit/write";
import { createNotification } from "@/lib/notifications/notify";

/**
 * Workspace & keanggotaan — Server Actions (ADR 0006).
 * Urutan penegakan (Gate 1 §4.1): sesi -> keanggotaan aktif (server) ->
 * kapabilitas -> validasi Zod -> eksekusi tenant-scoped -> ActionResult.
 * `workspace_id` TIDAK PERNAH diambil dari payload client.
 *
 * CATATAN Gate 2 (perbaikan F-01): kolom tulis/baca di sini SELARAS dengan
 * skema 0001 yang sebenarnya — `workspaces` punya `slug` (unique, NOT NULL),
 * `village_name` (NOT NULL), `created_by` (NOT NULL), dan TIDAK punya kolom
 * `desa`/`owner_user_id`. Input form `desa` dipetakan ke `village_name`;
 * `slug` dibuat server-side dari nama.
 *
 * CATATAN Gate 3: baris `workspace_modules` candidate/active di-seed oleh
 * trigger 0009 (G3-R06) — `createWorkspace` TIDAK mengulang seed.
 * Undangan nyata lewat Supabase Auth inviteUserByEmail (G3-R07).
 */

function isMissingTable(error: { code?: string; message?: string }): boolean {
  return (
    error.code === "PGRST205" || // PostgREST: tabel tidak ada di schema cache
    /relation .* does not exist/i.test(error.message ?? "")
  );
}

/** UUID (v1–v5) — dipakai memvalidasi `workspace_id` dari pemanggil server. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Peran yang boleh dikelola Admin (A5 C-4, ditegakkan juga RLS 0008). */
const ADMIN_MANAGEABLE_ROLES: Role[] = ["member", "editor", "coordinator"];

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Buat workspace baru; pembuat menjadi Owner.
 * Insert selaras 0001: `name`, `slug` (dibuat server-side, unik — coba
 * ulang dengan akhiran `-2`, `-3`, … bila bertabrakan), `village_name`
 * (dari input `desa`, atau nama workspace bila `desa` kosong),
 * `created_by = user.id`. Tidak ada kolom `desa`/`owner_user_id` di skema.
 */
export async function createWorkspace(
  input: CreateWorkspaceInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  let user;
  try {
    user = await requireUser();
  } catch {
    return fail("UNAUTHENTICATED", ERROR_MESSAGES.UNAUTHENTICATED);
  }

  const supabase = await createClient();
  const baseSlug = toWorkspaceSlug(parsed.data.name);
  const villageName = parsed.data.desa ?? parsed.data.name;
  let workspaceId: string | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
    const { data, error } = await supabase
      .from("workspaces")
      .insert({
        name: parsed.data.name,
        slug,
        village_name: villageName,
        created_by: user.id,
      })
      .select("id")
      .single();
    if (!error) {
      workspaceId = data.id;
      break;
    }
    // Tabrakan slug (UNIQUE, 23505) → coba akhiran berikutnya.
    // Error lain → berhenti.
    if (error.code !== "23505") break;
  }

  // F-34: cabang fallback kode-belum-diimplementasikan dihapus — tabel
  // `workspaces` dijamin ada oleh 0001 (live sejak Gate 2), dan fungsi ini
  // sendiri sudah diimplementasikan; kegagalan insert apa pun kini jujur
  // `UNKNOWN`.
  if (workspaceId === null) {
    return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);
  }

  const { error: memberError } = await supabase.from("memberships").insert({
    workspace_id: workspaceId,
    user_id: user.id,
    role: "owner",
    status: "active",
  });
  if (memberError) return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);

  revalidatePath("/workspace/select");
  revalidatePath("/dashboard");
  return ok({ id: workspaceId });
}

/**
 * Daftar workspace tempat pengguna menjadi anggota aktif.
 * Kolom dibaca selaras 0001: `village_name` (dipetakan ke field `desa`
 * di tipe aplikasi — lihat `types.ts`). Urutan eksplisit: created_at
 * membership menaik (G3-R04 — dipakai fallback resolveActiveWorkspace).
 */
export async function listMyWorkspaces(): Promise<ActionResult<MyWorkspace[]>> {
  try {
    await requireUser();
  } catch {
    return fail("UNAUTHENTICATED", ERROR_MESSAGES.UNAUTHENTICATED);
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("role, created_at, workspaces(id, name, village_name, created_at)")
    .eq("status", "active")
    .order("created_at", { ascending: true });

  if (error) {
    if (isMissingTable(error)) return ok([]);
    return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);
  }

  const list: MyWorkspace[] = (data ?? [])
    .filter((row) => row.workspaces !== null)
    .map((row) => {
      const ws = row.workspaces as unknown as {
        id: string;
        name: string;
        village_name: string | null;
        created_at: string;
      };
      return {
        id: ws.id,
        name: ws.name,
        desa: ws.village_name,
        createdAt: ws.created_at,
        role: row.role as Role,
      };
    });
  return ok(list);
}

const EMPTY_SUMMARY: DashboardSummary = {
  agendaHariIni: 0,
  tugasAktif: 0,
  tugasTerlambat: 0,
  programBerjalan: 0,
};

/**
 * Ringkasan dashboard — dihitung dari data (tanpa angka karangan).
 * Rumus: "terlambat" = due_at < hari ini (WIB); program berjalan =
 * status active.
 *
 * Perbaikan F-06: `workspaceId` adalah parameter WAJIB — semua hitungan
 * difilter `.eq("workspace_id", workspaceId)`. Pemanggil wajib memasok
 * workspace aktif; tanpa id yang valid aksi gagal VALIDATION, bukan
 * mengembalikan agregat tanpa filter. Bukan anggota aktif workspace itu →
 * FORBIDDEN.
 */
export async function getDashboardSummary(
  workspaceId: string,
): Promise<ActionResult<DashboardSummary>> {
  if (!UUID_PATTERN.test(workspaceId ?? "")) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION);
  }
  let user;
  try {
    user = await requireUser();
  } catch {
    return fail("UNAUTHENTICATED", ERROR_MESSAGES.UNAUTHENTICATED);
  }
  const supabase = await createClient();

  const { data: membership, error: memberError } = await supabase
    .from("memberships")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (memberError) {
    if (isMissingTable(memberError)) return ok(EMPTY_SUMMARY);
    return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);
  }
  if (!membership) {
    return fail("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);
  }

  const todayJakarta = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const [agenda, tugasAktif, tugasTerlambat, program] = await Promise.all([
    supabase.from("events").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).gte("starts_at", `${todayJakarta}T00:00:00+07:00`).lt("starts_at", `${todayJakarta}T23:59:59+07:00`).neq("status", "cancelled"),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).in("status", ["todo", "in_progress", "blocked"]),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).lt("due_at", `${todayJakarta}T00:00:00+07:00`).in("status", ["todo", "in_progress", "blocked"]),
    supabase.from("programs").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active"),
  ]);

  if (
    agenda.error && !isMissingTable(agenda.error) ||
    tugasAktif.error && !isMissingTable(tugasAktif.error) ||
    tugasTerlambat.error && !isMissingTable(tugasTerlambat.error) ||
    program.error && !isMissingTable(program.error)
  ) {
    return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);
  }
  if (
    isMissingTable(agenda.error ?? {}) ||
    isMissingTable(tugasAktif.error ?? {}) ||
    isMissingTable(program.error ?? {})
  ) {
    return ok(EMPTY_SUMMARY);
  }

  return ok({
    agendaHariIni: agenda.count ?? 0,
    tugasAktif: tugasAktif.count ?? 0,
    tugasTerlambat: tugasTerlambat.count ?? 0,
    programBerjalan: program.count ?? 0,
  });
}

/** Satu workspace (anggota aktif saja). */
export async function getWorkspace(
  workspaceId: string,
): Promise<
  ActionResult<{
    id: string;
    name: string;
    desa: string | null;
    timezone: string;
    createdAt: string;
    notificationPrefs: Record<string, boolean>;
  }>
> {
  try {
    const ctx = await requireMembership(workspaceId);
    const { data, error } = await ctx.supabase
      .from("workspaces")
      .select("id, name, village_name, timezone, created_at, notification_prefs")
      .eq("id", workspaceId)
      .maybeSingle();
    if (error || !data) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    return ok({
      id: data.id as string,
      name: data.name as string,
      desa: data.village_name as string | null,
      timezone: data.timezone as string,
      createdAt: data.created_at as string,
      notificationPrefs: (data.notification_prefs as Record<string, boolean> | null) ?? {},
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Daftar anggota workspace (Owner/Admin; tampilkan nama via profiles). */
export async function listMembers(
  workspaceId: string,
): Promise<
  ActionResult<
    {
      userId: string;
      role: Role;
      status: string;
      billingAccess: boolean;
      displayName: string | null;
    }[]
  >
> {
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    const { data, error } = await ctx.supabase
      .from("memberships")
      .select("user_id, role, status, billing_access")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: true });
    if (error) throw new Error("UNKNOWN");
    const userIds = (data ?? []).map((r) => r.user_id as string);
    const admin = createAdminClient();
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, display_name")
      .in("id", userIds.length > 0 ? userIds : ["00000000-0000-0000-0000-000000000000"]);
    const nameById = new Map<string, string>();
    for (const p of profiles ?? []) {
      nameById.set(p.id as string, p.display_name as string);
    }
    return ok(
      (data ?? []).map((r) => ({
        userId: r.user_id as string,
        role: r.role as Role,
        status: r.status as string,
        billingAccess: Boolean(r.billing_access),
        displayName: nameById.get(r.user_id as string) ?? null,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Daftar undangan workspace — tandai kedaluwarsa secara lazy (idempotent). */
export async function listInvitations(
  workspaceId: string,
): Promise<
  ActionResult<
    {
      id: string;
      email: string;
      role: string;
      status: string;
      emailStatus: string;
      emailSentAt: string | null;
      emailAttempts: number;
      expiresAt: string;
    }[]
  >
> {
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    const admin = createAdminClient();
    await admin
      .from("invitations")
      .update({ status: "expired" })
      .eq("workspace_id", workspaceId)
      .eq("status", "pending")
      .lt("expires_at", new Date().toISOString());
    const { data, error } = await ctx.supabase
      .from("invitations")
      .select("id, email, role, status, email_status, email_sent_at, email_attempts, expires_at")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    if (error) throw new Error("UNKNOWN");
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        email: r.email as string,
        role: r.role as string,
        status: r.status as string,
        emailStatus: (r.email_status as string | null) ?? "pending",
        emailSentAt: (r.email_sent_at as string | null) ?? null,
        emailAttempts: (r.email_attempts as number | null) ?? 0,
        expiresAt: r.expires_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Undang anggota (S14, G3-R07, nyata). Owner/Admin + manageMembers.
 * Satu undangan aktif per (workspace, email). Token mentah 32 byte acak —
 * HANYA sha256-nya disimpan; tautan email = tautan konfirmasi Supabase
 * (inviteUserByEmail, SMTP bawaan, kuota proyek 2/jam). Gagal kirim
 * (429) → email_status='failed', terlihat di S14 + bisa kirim ulang.
 */
export async function inviteMember(
  workspaceId: string,
  input: InviteMemberInput,
): Promise<ActionResult<{ invitationId: string; emailStatus: string }>> {
  const parsed = inviteMemberSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    const rl = await checkRateLimit(
      `invite:${workspaceId}`,
      RATE_LIMITS.inviteMember.limit,
      RATE_LIMITS.inviteMember.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const email = parsed.data.email.toLowerCase();
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("invitations")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("email", email)
      .eq("status", "pending")
      .maybeSingle();
    if (existing) throw new Error("CONFLICT");
    // S-03: anggota aktif/suspended TIDAK diundang ulang — penegakan
    // otoritatif ada di RPC accept_invitation (cek membership lewat
    // auth.users di SQL); di sini tidak ada join email→user_id yang
    // andal lewat client JS, jadi undangan ganda ditolak saat diterima
    // (VALIDATION), bukan saat dikirim.

    const token = randomBytes(32).toString("hex");
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: invitation, error: insertError } = await ctx.supabase
      .from("invitations")
      .insert({
        workspace_id: workspaceId,
        email,
        role: parsed.data.role,
        token_hash: tokenHash,
        status: "pending",
        expires_at: expiresAt,
        invited_by: ctx.user.id,
        email_status: "pending",
        email_attempts: 0,
      })
      .select("id")
      .single();
    if (insertError || !invitation) throw new Error("UNKNOWN");
    const invitationId = invitation.id as string;

    const { error: mailError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${env.appUrl()}/invite/${invitationId}`,
      data: { invitation_id: invitationId, workspace_id: workspaceId, role: parsed.data.role },
    });
    if (mailError) {
      const isRateLimit = /over_email_send_rate_limit|429/i.test(mailError.message);
      await admin
        .from("invitations")
        .update({
          email_status: "failed",
          email_error: isRateLimit ? "rate_limit" : "send_failed",
          email_attempts: 1,
        })
        .eq("id", invitationId);
      await writeAuditLog({
        workspaceId,
        actorUserId: ctx.user.id,
        action: "invitation_email_failed",
        entityType: "invitation",
        entityId: invitationId,
        metadata: { email_hash: sha256Hex(email) },
      });
      return fail(
        "INVITATION_EMAIL_FAILED",
        isRateLimit
          ? "Email undangan gagal terkirim (limit email proyek 2/jam) — coba kirim ulang nanti."
          : ERROR_MESSAGES.INVITATION_EMAIL_FAILED,
      );
    }
    await admin
      .from("invitations")
      .update({ email_status: "sent", email_sent_at: new Date().toISOString(), email_attempts: 1 })
      .eq("id", invitationId);
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "invitation_sent",
      entityType: "invitation",
      entityId: invitationId,
      metadata: { role: parsed.data.role },
    });
    revalidatePath("/tim");
    return ok({ invitationId, emailStatus: "sent" });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Kirim ulang undangan (hanya pending). Guard kuota proyek: hitung
 * undangan yang terkirim 60 menit terakhir di SEMUA workspace — bila
 * sudah 2, tolak RATE_LIMITED (kuota proyek 2/jam, berbagi dengan reset).
 * Celah yang diakui: reset password tidak tercatat di invitations, jadi
 * kirim ulang masih bisa kena 429 Supabase — saat itu tandai failed.
 */
export async function resendInvitation(
  input: InvitationIdInput,
): Promise<ActionResult<{ emailStatus: string }>> {
  const parsed = invitationIdSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const admin = createAdminClient();
    const { data: invitation } = await admin
      .from("invitations")
      .select("id, workspace_id, email, role, status, email_sent_at, email_error")
      .eq("id", parsed.data.invitation_id)
      .maybeSingle();
    if (!invitation) throw new Error("NOT_FOUND");
    await requireMembership(invitation.workspace_id as string, "manageMembers");
    if (invitation.status !== "pending") throw new Error("VALIDATION");
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from("invitations")
      .select("id", { count: "exact", head: true })
      .eq("email_status", "sent")
      .gte("email_sent_at", oneHourAgo);
    if ((count ?? 0) >= 2) throw new Error("RATE_LIMITED");
    const { error: mailError } = await admin.auth.admin.inviteUserByEmail(
      invitation.email as string,
      {
        redirectTo: `${env.appUrl()}/invite/${invitation.id as string}`,
        data: {
          invitation_id: invitation.id as string,
          workspace_id: invitation.workspace_id as string,
          role: invitation.role as string,
        },
      },
    );
    if (mailError) {
      await admin
        .from("invitations")
        .update({
          email_status: "failed",
          email_error: /over_email_send_rate_limit|429/i.test(mailError.message)
            ? "rate_limit"
            : "send_failed",
          email_attempts: ((invitation as { email_attempts?: number }).email_attempts ?? 0) + 1,
        })
        .eq("id", invitation.id);
      return fail("INVITATION_EMAIL_FAILED", ERROR_MESSAGES.INVITATION_EMAIL_FAILED);
    }
    await admin
      .from("invitations")
      .update({ email_status: "sent", email_sent_at: new Date().toISOString() })
      .eq("id", invitation.id);
    return ok({ emailStatus: "sent" });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Cabut undangan (Owner/Admin; hanya pending → revoked). */
export async function revokeInvitation(
  input: InvitationIdInput,
): Promise<ActionResult<{ revoked: boolean }>> {
  const parsed = invitationIdSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const admin = createAdminClient();
    const { data: invitation } = await admin
      .from("invitations")
      .select("id, workspace_id, status")
      .eq("id", parsed.data.invitation_id)
      .maybeSingle();
    if (!invitation) throw new Error("NOT_FOUND");
    const ctx = await requireMembership(invitation.workspace_id as string, "manageMembers");
    if (invitation.status !== "pending") throw new Error("VALIDATION");
    await admin
      .from("invitations")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("id", invitation.id);
    await writeAuditLog({
      workspaceId: invitation.workspace_id as string,
      actorUserId: ctx.user.id,
      action: "invitation_revoked",
      entityType: "invitation",
      entityId: invitation.id as string,
    });
    return ok({ revoked: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Ubah peran anggota (Owner/Admin; Admin hanya kelola member/editor/coordinator). */
export async function updateMemberRole(
  workspaceId: string,
  input: UpdateMemberRoleInput,
): Promise<ActionResult<{ updated: boolean }>> {
  const parsed = updateMemberRoleSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    const { data: target } = await ctx.supabase
      .from("memberships")
      .select("role, status")
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id)
      .maybeSingle();
    if (!target) throw new Error("NOT_FOUND");
    if ((target.role as string) === "owner") throw new Error("FORBIDDEN");
    if (ctx.role === "admin" && !ADMIN_MANAGEABLE_ROLES.includes(parsed.data.role as Role)) {
      throw new Error("FORBIDDEN");
    }
    if (ctx.role === "admin" && !ADMIN_MANAGEABLE_ROLES.includes(target.role as Role)) {
      throw new Error("FORBIDDEN");
    }
    const { error } = await ctx.supabase
      .from("memberships")
      .update({ role: parsed.data.role })
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "member_role_changed",
      entityType: "membership",
      metadata: {
        target_user_id: parsed.data.member_user_id,
        from_role: target.role as string,
        to_role: parsed.data.role,
      },
    });
    return ok({ updated: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Nonaktifkan anggota — WAJIB alih tugas. Tugas (assignee) + agenda
 * (owner) target dialihkan ke anggota aktif lain; sesi target dicabut
 * (admin.signOut global); audit + notifikasi.
 */
export async function suspendMember(
  workspaceId: string,
  input: SuspendMemberInput,
): Promise<ActionResult<{ suspended: boolean }>> {
  const parsed = suspendMemberSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    if (parsed.data.member_user_id === parsed.data.reassign_to_user_id) {
      throw new Error("VALIDATION");
    }
    const { data: target } = await ctx.supabase
      .from("memberships")
      .select("role, status")
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id)
      .maybeSingle();
    if (!target) throw new Error("NOT_FOUND");
    if ((target.role as string) === "owner") throw new Error("FORBIDDEN");
    if ((target.status as string) !== "active") throw new Error("VALIDATION");
    if (ctx.role === "admin" && !ADMIN_MANAGEABLE_ROLES.includes(target.role as Role)) {
      throw new Error("FORBIDDEN");
    }
    const { data: replacement } = await ctx.supabase
      .from("memberships")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.reassign_to_user_id)
      .eq("status", "active")
      .maybeSingle();
    if (!replacement) throw new Error("VALIDATION");
    const admin = createAdminClient();
    await admin
      .from("tasks")
      .update({ assignee_user_id: parsed.data.reassign_to_user_id })
      .eq("workspace_id", workspaceId)
      .eq("assignee_user_id", parsed.data.member_user_id)
      .neq("status", "cancelled");
    await admin
      .from("events")
      .update({ owner_user_id: parsed.data.reassign_to_user_id })
      .eq("workspace_id", workspaceId)
      .eq("owner_user_id", parsed.data.member_user_id)
      .neq("status", "cancelled");
    const { error } = await admin
      .from("memberships")
      .update({ status: "suspended" })
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id);
    if (error) throw new Error("UNKNOWN");
    await admin.auth.admin.signOut(parsed.data.member_user_id, "global");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "member_suspended",
      entityType: "membership",
      metadata: {
        target_user_id: parsed.data.member_user_id,
        reassign_to_user_id: parsed.data.reassign_to_user_id,
      },
    });
    await createNotification({
      workspaceId,
      recipientUserId: parsed.data.member_user_id,
      type: "member_suspended",
      title: "Keanggotaan Anda dinonaktifkan",
      body: "Tugas dan agenda Anda telah dialihkan ke anggota lain.",
    });
    return ok({ suspended: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Aktifkan kembali anggota yang dinonaktifkan. */
export async function reactivateMember(
  workspaceId: string,
  input: ReactivateMemberInput,
): Promise<ActionResult<{ reactivated: boolean }>> {
  const parsed = reactivateMemberSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    const { data: target } = await ctx.supabase
      .from("memberships")
      .select("role, status")
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id)
      .maybeSingle();
    if (!target) throw new Error("NOT_FOUND");
    if ((target.status as string) !== "suspended") throw new Error("VALIDATION");
    if (ctx.role === "admin" && !ADMIN_MANAGEABLE_ROLES.includes(target.role as Role)) {
      throw new Error("FORBIDDEN");
    }
    const { error } = await ctx.supabase
      .from("memberships")
      .update({ status: "active" })
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "member_reactivated",
      entityType: "membership",
      metadata: { target_user_id: parsed.data.member_user_id },
    });
    return ok({ reactivated: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Alih kepemilikan workspace (Owner saja). S-06: ATOMIK via RPC
 * `transfer_workspace_ownership` (0009 §12) — satu transaksi: kunci kedua
 * baris membership, promosikan target, hapus + insert-ulang Owner lama
 * sebagai admin, tulis audit. Tiga langkah berurutan tanpa transaksi
 * sebelumnya bisa meninggalkan 2 Owner atau Owner yang hilang.
 * S-06 juga: pemanggil wajib AAL2 (aksi memindahkan kendali penuh).
 */
export async function transferWorkspaceOwnership(
  workspaceId: string,
  input: TransferOwnershipInput,
): Promise<ActionResult<{ transferred: boolean }>> {
  const parsed = transferOwnershipSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    if (ctx.role !== "owner") throw new Error("FORBIDDEN");
    if (parsed.data.new_owner_user_id === ctx.user.id) throw new Error("VALIDATION");
    // AAL2 sebelum RPC: sesi yang hanya kata sandi tidak boleh memindahkan
    // kendali penuh workspace.
    await requireAal2();
    const admin = createAdminClient();
    const { error } = await admin.rpc("transfer_workspace_ownership", {
      p_workspace_id: workspaceId,
      p_caller_user_id: ctx.user.id,
      p_new_owner_user_id: parsed.data.new_owner_user_id,
    });
    if (error) {
      // RPC melempar VALIDATION/FORBIDDEN/NOT_FOUND sesuai kegagalannya.
      const msg = error.message ?? "";
      if (/bukan Owner|tidak aktif|bukan anggota/i.test(msg)) throw new Error("FORBIDDEN");
      if (/tidak ditemukan/i.test(msg)) throw new Error("NOT_FOUND");
      throw new Error("VALIDATION");
    }
    await createNotification({
      workspaceId,
      recipientUserId: parsed.data.new_owner_user_id,
      type: "ownership_transferred",
      title: "Anda kini Pemilik workspace",
      body: "Kepemilikan workspace dialihkan kepada Anda.",
    });
    revalidatePath("/pengaturan");
    return ok({ transferred: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Ubah pengaturan workspace (Owner/Admin, manageWorkspace).
 * Setup-allowlist: field dasar + notification_prefs boleh tanpa entitlement.
 */
export async function updateWorkspaceSettings(
  workspaceId: string,
  input: UpdateWorkspaceSettingsInput,
): Promise<ActionResult<{ updated: boolean }>> {
  const parsed = updateWorkspaceSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageWorkspace");
    const patch: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (parsed.data.village_name !== undefined) patch.village_name = parsed.data.village_name;
    if (parsed.data.district_name !== undefined) patch.district_name = parsed.data.district_name;
    if (parsed.data.regency_name !== undefined) patch.regency_name = parsed.data.regency_name;
    if (parsed.data.province_name !== undefined) patch.province_name = parsed.data.province_name;
    if (parsed.data.timezone !== undefined) patch.timezone = parsed.data.timezone;
    if (parsed.data.notification_prefs !== undefined) {
      patch.notification_prefs = parsed.data.notification_prefs;
    }
    if (Object.keys(patch).length === 0) {
      return fail("VALIDATION", ERROR_MESSAGES.VALIDATION);
    }
    const { error } = await ctx.supabase
      .from("workspaces")
      .update(patch)
      .eq("id", workspaceId);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "workspace_settings_updated",
      entityType: "workspace",
      entityId: workspaceId,
    });
    revalidatePath("/pengaturan");
    return ok({ updated: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Pilih workspace aktif (G3-R04): cek membership aktif, tulis
 * `profiles.active_workspace_id` (RLS diri sendiri), revalidate.
 * Bukan anggota aktif → FORBIDDEN (bukan VALIDATION — ini otorisasi).
 */
export async function setActiveWorkspace(
  input: SetActiveWorkspaceInput,
): Promise<ActionResult<{ workspaceId: string }>> {
  const parsed = setActiveWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const user = await requireUser();
    const supabase = await createClient();
    const { data: membership } = await supabase
      .from("memberships")
      .select("id")
      .eq("workspace_id", parsed.data.workspace_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (!membership) throw new Error("FORBIDDEN");
    const { error } = await supabase
      .from("profiles")
      .update({ active_workspace_id: parsed.data.workspace_id })
      .eq("id", user.id);
    if (error) throw new Error("UNKNOWN");
    revalidatePath("/dashboard");
    revalidatePath("/workspace/select");
    return ok({ workspaceId: parsed.data.workspace_id });
  } catch (error) {
    return failFromThrown(error);
  }
}

