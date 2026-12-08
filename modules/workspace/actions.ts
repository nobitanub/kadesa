"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { fail, ok, ERROR_MESSAGES, type ActionResult } from "@/lib/action-result";
import {
  createWorkspaceSchema,
  inviteMemberSchema,
  type CreateWorkspaceInput,
  type InviteMemberInput,
} from "@/lib/validations/workspace";
import { hasCapability, type Role } from "@/lib/permissions/roles";
import { toWorkspaceSlug } from "./slug";
import type { DashboardSummary, MyWorkspace } from "./types";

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
 * `slug` dibuat server-side dari nama. Migrasi 0001–0008 ada di repo tapi
 * BELUM dieksekusi di Supabase live, jadi fallback "tabel belum ada"
 * (NOT_IMPLEMENTED / 0 yang jujur) dipertahankan sampai eksekusi live.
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
  let lastError: { code?: string; message?: string } | null = null;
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
    lastError = error;
    // Tabrakan slug (UNIQUE, 23505) → coba akhiran berikutnya.
    // Error lain (termasuk tabel belum ada) → berhenti.
    if (error.code !== "23505") break;
  }

  if (workspaceId === null) {
    if (lastError && isMissingTable(lastError)) {
      return fail("NOT_IMPLEMENTED", "Workspace belum bisa dibuat — tabel workspaces disiapkan di Gate 2 (backend).");
    }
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
 * di tipe aplikasi — lihat `types.ts`).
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
    .select("role, workspaces(id, name, village_name, created_at)")
    .eq("status", "active");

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
 * status active. Sampai tabel domain ada, kembalikan 0 (kosong, jujur).
 *
 * Perbaikan F-06: `workspaceId` adalah parameter WAJIB — semua hitungan
 * difilter `.eq("workspace_id", workspaceId)` (sebelumnya agregat lintas
 * semua workspace pengguna). Pemanggil wajib memasok workspace aktif
 * (sumbernya dari F-04); tanpa id yang valid aksi gagal VALIDATION, bukan
 * mengembalikan agregat tanpa filter. Bukan anggota aktif workspace itu →
 * FORBIDDEN (RLS juga membatasi, tapi FORBIDDEN lebih jujur daripada 0).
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
    isMissingTable(tugasTerlambat.error ?? {}) ||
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

/**
 * Undang anggota (S14). Pemeriksaan peran server-side di sini;
 * pengiriman undangan bertoken + email diselesaikan di Gate 2 (backend)
 * bersama tabel `invitations` (token_hash, expires_at).
 *
 * Perbaikan F-13 (A5 C-4): skema `inviteMemberSchema` TIDAK lagi
 * mengizinkan peran `admin` — Admin hanya dibuat Owner lewat perubahan
 * membership langsung, dan CHECK `invitations.role` di 0008 juga
 * melarangnya. Jadi Admin yang mengundang hanya bisa mengundang
 * editor/coordinator/member/auditor.
 */
export async function inviteMember(
  workspaceId: string,
  input: InviteMemberInput,
): Promise<ActionResult<{ invited: boolean }>> {
  const parsed = inviteMemberSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  let user;
  try {
    user = await requireUser();
  } catch {
    return fail("UNAUTHENTICATED", ERROR_MESSAGES.UNAUTHENTICATED);
  }
  void user;
  const supabase = await createClient();
  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", (await supabase.auth.getUser()).data.user?.id ?? "")
    .eq("status", "active")
    .single();

  if (!membership || !hasCapability(membership.role as Role, "manageMembers")) {
    return fail("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);
  }
  return fail(
    "NOT_IMPLEMENTED",
    "Undangan bertoken belum aktif — diselesaikan bersama tabel invitations di Gate 2 (backend).",
  );
}
