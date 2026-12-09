"use server";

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
  createMemberAccountSchema,
  createWorkspaceSchema,
  reactivateMemberSchema,
  resetMemberPasswordSchema,
  setActiveWorkspaceSchema,
  suspendMemberSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  updateWorkspaceSettingsSchema,
  type CreateMemberAccountInput,
  type CreateWorkspaceInput,
  type ReactivateMemberInput,
  type ResetMemberPasswordInput,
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
import { writeAuditLog } from "@/lib/audit/write";
import { createNotification } from "@/lib/notifications/notify";
import { syntheticEmailForUsername } from "@/lib/auth/username";
import { generateTemporaryPassword } from "@/lib/auth/temp-password";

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
 * Anggota dibuat langsung oleh owner/admin (username + kata sandi
 * sementara, 2026-12-09) — tanpa undangan email.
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
      username: string | null;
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
      .select("id, display_name, username")
      .in("id", userIds.length > 0 ? userIds : ["00000000-0000-0000-0000-000000000000"]);
    const nameById = new Map<string, string>();
    const usernameById = new Map<string, string | null>();
    for (const p of profiles ?? []) {
      nameById.set(p.id as string, p.display_name as string);
      usernameById.set(p.id as string, (p.username as string | null) ?? null);
    }
    return ok(
      (data ?? []).map((r) => ({
        userId: r.user_id as string,
        role: r.role as Role,
        status: r.status as string,
        billingAccess: Boolean(r.billing_access),
        displayName: nameById.get(r.user_id as string) ?? null,
        username: usernameById.get(r.user_id as string) ?? null,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Tambah anggota langsung (model 2026-12-09, tanpa undangan email).
 * Owner/Admin (manageMembers) membuatkan akun: nama + username unik
 * global + peran (bukan Owner; Admin hanya boleh membuat
 * member/editor/coordinator — A5 C-4). Sistem membuat kata sandi
 * sementara yang dikembalikan SEKALI ke pembuat untuk diberikan ke
 * anggota; tidak disimpan di DB/log/audit. Akun Auth memakai email
 * sintetis internal; profil diisi username + must_change_password
 * (trigger handle_new_user membuat baris profil, lalu diperbarui di
 * sini via admin client). Membership gagal → akun Auth dihapus
 * (rollback), tidak ada akun yatim.
 */
export async function createMemberAccount(
  workspaceId: string,
  input: CreateMemberAccountInput,
): Promise<
  ActionResult<{ userId: string; username: string; temporaryPassword: string }>
> {
  const parsed = createMemberAccountSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    if (ctx.role === "admin" && !ADMIN_MANAGEABLE_ROLES.includes(parsed.data.role as Role)) {
      throw new Error("FORBIDDEN");
    }
    const rl = await checkRateLimit(
      `create-member:${workspaceId}`,
      RATE_LIMITS.createMemberAccount.limit,
      RATE_LIMITS.createMemberAccount.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const { name, username, role } = parsed.data;
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("profiles")
      .select("id")
      .eq("username", username)
      .maybeSingle();
    if (existing) {
      return fail("CONFLICT", "Username sudah dipakai. Pilih username lain.", {
        username: ["Username sudah dipakai. Pilih username lain."],
      });
    }
    const temporaryPassword = generateTemporaryPassword();
    const { data: created, error: createError } =
      await admin.auth.admin.createUser({
        email: syntheticEmailForUsername(username),
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: { display_name: name, username },
      });
    if (createError || !created.user) {
      // Email sintetis bertabrakan = username sudah dipakai akun lain.
      if (/already|exists|registered/i.test(createError?.message ?? "")) {
        return fail("CONFLICT", "Username sudah dipakai. Pilih username lain.", {
          username: ["Username sudah dipakai. Pilih username lain."],
        });
      }
      throw new Error("UNKNOWN");
    }
    const newUserId = created.user.id;
    const rollback = async () => {
      await admin.auth.admin.deleteUser(newUserId).catch(() => undefined);
    };
    // Profil dibuat trigger handle_new_user; lengkapi username + flag
    // wajib ganti. Upsert menjaga bila trigger belum jalan.
    const { error: profileError } = await admin.from("profiles").upsert(
      {
        id: newUserId,
        display_name: name,
        username,
        must_change_password: true,
      },
      { onConflict: "id" },
    );
    if (profileError) {
      await rollback();
      if (profileError.code === "23505") {
        return fail("CONFLICT", "Username sudah dipakai. Pilih username lain.", {
          username: ["Username sudah dipakai. Pilih username lain."],
        });
      }
      throw new Error("UNKNOWN");
    }
    const { error: memberError } = await admin.from("memberships").insert({
      workspace_id: workspaceId,
      user_id: newUserId,
      role,
      status: "active",
    });
    if (memberError) {
      await rollback();
      throw new Error("UNKNOWN");
    }
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "member_account_created",
      entityType: "membership",
      metadata: { target_user_id: newUserId, username, role },
    });
    revalidatePath("/tim");
    return ok({ userId: newUserId, username, temporaryPassword });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Reset kata sandi anggota oleh owner/admin: kata sandi sementara baru
 * ditampilkan sekali, anggota wajib menggantinya saat login berikut,
 * sesi lama target dicabut. Target harus anggota workspace yang sama
 * dan bukan Owner (Admin hanya member/editor/coordinator — A5 C-4).
 */
export async function resetMemberPassword(
  workspaceId: string,
  input: ResetMemberPasswordInput,
): Promise<ActionResult<{ username: string | null; temporaryPassword: string }>> {
  const parsed = resetMemberPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId, "manageMembers");
    const rl = await checkRateLimit(
      `reset-member:${workspaceId}`,
      RATE_LIMITS.resetMemberPassword.limit,
      RATE_LIMITS.resetMemberPassword.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const { data: target } = await ctx.supabase
      .from("memberships")
      .select("role, status")
      .eq("workspace_id", workspaceId)
      .eq("user_id", parsed.data.member_user_id)
      .maybeSingle();
    if (!target) throw new Error("NOT_FOUND");
    if ((target.role as string) === "owner") throw new Error("FORBIDDEN");
    if (ctx.role === "admin" && !ADMIN_MANAGEABLE_ROLES.includes(target.role as Role)) {
      throw new Error("FORBIDDEN");
    }
    const admin = createAdminClient();
    const temporaryPassword = generateTemporaryPassword();
    const { error: updateError } = await admin.auth.admin.updateUserById(
      parsed.data.member_user_id,
      { password: temporaryPassword },
    );
    if (updateError) throw new Error("UNKNOWN");
    await admin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", parsed.data.member_user_id);
    await admin.auth.admin.signOut(parsed.data.member_user_id, "global");
    const { data: profile } = await admin
      .from("profiles")
      .select("username")
      .eq("id", parsed.data.member_user_id)
      .maybeSingle();
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "member_password_reset",
      entityType: "membership",
      metadata: { target_user_id: parsed.data.member_user_id },
    });
    return ok({
      username: (profile?.username as string | null) ?? null,
      temporaryPassword,
    });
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

