"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  acceptInviteSchema,
  declineInvitationSchema,
  loginSchema,
  requestResetSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signUpSchema,
  verifyMfaSchema,
  type AcceptInviteInput,
  type DeclineInvitationInput,
  type LoginInput,
  type RequestResetInput,
  type ResendVerificationInput,
  type ResetPasswordInput,
  type SignUpInput,
  type VerifyMfaInput,
} from "@/lib/validations/auth";
import { env } from "@/lib/env";
import { requireAal2, requireUser } from "@/lib/auth/session";
import {
  checkRateLimit,
  hashClientIp,
  hashRateLimitValue,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { writeAuditLog, writePlatformAuditLog } from "@/lib/audit/write";

/**
 * Fallback H-5 (§7.3): bila trigger handle_new_user (0009) belum jalan,
 * buat profil idempotent di sini. Bukan pengganti trigger — dicatat
 * lewat console.warn supaya trigger yang hilang tidak disembunyikan.
 * Bila trigger terverifikasi jalan di staging, fallback ini dihapus Gate 4.
 */
async function ensureProfileFallback(
  userId: string,
  displayName: string,
): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (!data) {
      console.warn(
        "ensureProfile fallback dipakai — trigger handle_new_user belum membuat profil",
      );
      await admin.from("profiles").insert({
        id: userId,
        display_name: displayName.slice(0, 120) || "Pengguna",
      });
    }
  } catch {
    // Jangan gagalkan login/sign-up karena fallback profil.
  }
}

/**
 * S01 — Masuk dengan email + kata sandi (Supabase Auth).
 * Sesi cookie-based SSR; token tidak pernah ke localStorage (A5 T-7).
 * Rate limit 5 gagal/15 mnt per (IP+email); login gagal → audit
 * login_failed (email_hash saja). Pesan gagal generik (tidak membedakan
 * "email tak ada" vs "kata sandi salah").
 */
export async function signIn(
  input: LoginInput,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  const { email, password } = parsed.data;
  // S-08: kunci per (IP + email) — satu penyerang tidak bisa mengunci akun
  // korban dari mana saja; korban dari IP lain tetap bisa masuk.
  const ipHash = await hashClientIp();
  const rl = await checkRateLimit(
    `signin:${hashRateLimitValue(email.toLowerCase())}:${ipHash}`,
    RATE_LIMITS.signIn.limit,
    RATE_LIMITS.signIn.windowSeconds,
  );
  if (!rl.allowed) return fail("RATE_LIMITED", ERROR_MESSAGES.RATE_LIMITED);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    // S-12: login gagal DIAUDIT ke platform_audit_logs (tanpa workspace —
    // audit_logs ber-FK workspace, workspace belum diketahui saat gagal).
    // Hanya hash email yang disimpan, bukan email mentah.
    await writePlatformAuditLog({
      actorUserId: null,
      action: "login_failed",
      entityType: "auth_session",
      metadata: { email_hash: hashRateLimitValue(email.toLowerCase()) },
    });
    return fail("UNAUTHENTICATED", "Email atau kata sandi salah.");
  }
  await ensureProfileFallback(
    data.user.id,
    (data.user.user_metadata?.display_name as string | undefined) ??
      data.user.email?.split("@")[0] ??
      "Pengguna",
  );
  return ok({ redirectTo: "/dashboard" });
}

/** Daftar Owner baru (S01) — profil dibuat trigger 0009, bukan aksi ini. */
export async function signUp(
  input: SignUpInput,
): Promise<ActionResult<{ userId: string; needsEmailVerification: boolean }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  // S-08: kunci per-IP (5/jam) + backstop global longgar (50/jam) —
  // satu aktor tidak lagi bisa menghabiskan kuota pendaftaran semua orang.
  const ipHash = await hashClientIp();
  const rlIp = await checkRateLimit(
    `signup:${ipHash}`,
    RATE_LIMITS.signUp.limit,
    RATE_LIMITS.signUp.windowSeconds,
  );
  const rlGlobal = await checkRateLimit(
    "signup:global",
    RATE_LIMITS.signUpGlobal.limit,
    RATE_LIMITS.signUpGlobal.windowSeconds,
  );
  if (!rlIp.allowed || !rlGlobal.allowed) {
    return fail("RATE_LIMITED", ERROR_MESSAGES.RATE_LIMITED);
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName },
      emailRedirectTo: `${env.appUrl()}/workspace/setup`,
    },
  });
  if (error || !data.user) {
    // Pesan generik: jangan bocorkan apakah email sudah terdaftar.
    return ok({ userId: "", needsEmailVerification: true });
  }
  await ensureProfileFallback(data.user.id, parsed.data.displayName);
  return ok({ userId: data.user.id, needsEmailVerification: true });
}

/**
 * S02 — Minta tautan reset password lewat email. Respons selalu sukses
 * generik (jangan bocorkan email terdaftar). Limit email proyek 2/jam:
 * bila Supabase 429 (over_email_send_rate_limit) → RATE_LIMITED + pesan
 * jujur (bukan sukses palsu).
 */
export async function requestPasswordReset(
  input: RequestResetInput,
): Promise<ActionResult<{ sent: boolean }>> {
  const parsed = requestResetSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  const rl = await checkRateLimit(
    `reset:${hashRateLimitValue(parsed.data.email.toLowerCase())}`,
    RATE_LIMITS.requestPasswordReset.limit,
    RATE_LIMITS.requestPasswordReset.windowSeconds,
  );
  if (!rl.allowed) return fail("RATE_LIMITED", ERROR_MESSAGES.RATE_LIMITED);
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${env.appUrl()}/reset-password`,
  });
  if (error && /over_email_send_rate_limit|429/i.test(error.message)) {
    return fail(
      "RATE_LIMITED",
      "Email reset berbagi kuota 2/jam dengan undangan — coba lagi setelah 1 jam.",
    );
  }
  return ok({ sent: true });
}

/** S02 — Atur kata sandi baru (sesi recovery dari tautan email). */
export async function resetPassword(
  input: ResetPasswordInput,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  if (error) return fail("UNAUTHENTICATED", "Tautan reset tidak valid atau sudah kedaluwarsa.");
  return ok({ redirectTo: "/login" });
}

/** Kirim ulang email verifikasi (rate limit 1/mnt per email). */
export async function resendVerificationEmail(
  input: ResendVerificationInput,
): Promise<ActionResult<{ sent: boolean }>> {
  const parsed = resendVerificationSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  const rl = await checkRateLimit(
    `resend:${hashRateLimitValue(parsed.data.email.toLowerCase())}`,
    RATE_LIMITS.resendVerificationEmail.limit,
    RATE_LIMITS.resendVerificationEmail.windowSeconds,
  );
  if (!rl.allowed) return fail("RATE_LIMITED", ERROR_MESSAGES.RATE_LIMITED);
  const supabase = await createClient();
  await supabase.auth.resend({ type: "signup", email: parsed.data.email });
  return ok({ sent: true });
}

/**
 * S03 — Terima undangan (G3-R07, UBAH TOTAL): hanya invitation_id.
 * Sesi login ada; user.email == invitations.email (baca via admin client —
 * RLS melarang SELECT token_hash peran aplikasi); status pending;
 * expires_at > now. Di dalam: baca token_hash via admin → RPC
 * accept_invitation(token_hash, user.id) → membership aktif.
 */
export async function acceptInvitation(
  input: AcceptInviteInput,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const user = await requireUser();
    const ipHash = await hashClientIp();
    const rl = await checkRateLimit(
      `accept-invite:${ipHash}:${parsed.data.invitation_id}`,
      RATE_LIMITS.acceptInvitation.limit,
      RATE_LIMITS.acceptInvitation.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const admin = createAdminClient();
    const { data: invitation, error } = await admin
      .from("invitations")
      .select("id, workspace_id, email, role, token_hash, status, expires_at")
      .eq("id", parsed.data.invitation_id)
      .maybeSingle();
    if (error || !invitation) throw new Error("NOT_FOUND");
    if ((invitation.email as string).toLowerCase() !== (user.email ?? "").toLowerCase()) {
      throw new Error("FORBIDDEN");
    }
    if (invitation.status === "accepted") throw new Error("CONFLICT");
    if (invitation.status !== "pending") throw new Error("VALIDATION");
    if (new Date(invitation.expires_at as string).getTime() <= Date.now()) {
      await admin
        .from("invitations")
        .update({ status: "expired" })
        .eq("id", invitation.id);
      throw new Error("VALIDATION");
    }
    const { error: rpcError } = await admin.rpc("accept_invitation", {
      p_token_hash: invitation.token_hash as string,
      p_user_id: user.id,
    });
    if (rpcError) throw new Error("VALIDATION");
    await writeAuditLog({
      workspaceId: invitation.workspace_id as string,
      actorUserId: user.id,
      action: "invitation_accepted",
      entityType: "invitation",
      entityId: invitation.id as string,
      metadata: { role: invitation.role as string },
    });
    return ok({ redirectTo: "/dashboard" });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** S03 — Tolak undangan: status → declined. */
export async function declineInvitation(
  input: DeclineInvitationInput,
): Promise<ActionResult<{ declined: boolean }>> {
  const parsed = declineInvitationSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const user = await requireUser();
    const admin = createAdminClient();
    const { data: invitation } = await admin
      .from("invitations")
      .select("id, workspace_id, email, status")
      .eq("id", parsed.data.invitation_id)
      .maybeSingle();
    if (!invitation) throw new Error("NOT_FOUND");
    if ((invitation.email as string).toLowerCase() !== (user.email ?? "").toLowerCase()) {
      throw new Error("FORBIDDEN");
    }
    if (invitation.status !== "pending") throw new Error("VALIDATION");
    await admin
      .from("invitations")
      .update({ status: "declined", revoked_at: new Date().toISOString() })
      .eq("id", invitation.id);
    await writeAuditLog({
      workspaceId: invitation.workspace_id as string,
      actorUserId: user.id,
      action: "invitation_declined",
      entityType: "invitation",
      entityId: invitation.id as string,
    });
    return ok({ declined: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Baca publik undangan (S03, tanpa sesi): kembalikan HANYA workspaceName,
 * role, emailMasked, status, expiresAt. TIDAK PERNAH token_hash/invited_by.
 */
export async function getInvitationPublic(invitationId: string): Promise<
  ActionResult<{
    workspaceName: string;
    role: string;
    emailMasked: string;
    status: string;
    expiresAt: string;
  }>
> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invitationId)) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION);
  }
  const admin = createAdminClient();
  const { data: invitation } = await admin
    .from("invitations")
    .select("workspace_id, email, role, status, expires_at")
    .eq("id", invitationId)
    .maybeSingle();
  if (!invitation) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
  const { data: workspace } = await admin
    .from("workspaces")
    .select("name")
    .eq("id", invitation.workspace_id as string)
    .maybeSingle();
  const email = invitation.email as string;
  const [local, domain] = email.split("@");
  const emailMasked = `${local.slice(0, 2)}***@${domain ?? ""}`;
  return ok({
    workspaceName: (workspace?.name as string | undefined) ?? "Workspace Kadesa",
    role: invitation.role as string,
    emailMasked,
    status: invitation.status as string,
    expiresAt: invitation.expires_at as string,
  });
}

/**
 * Cabut semua sesi DIRI SENDIRI (S18). S-10: parameter target DIHAPUS —
 * fungsi ini tidak lagi menerima userId siapa pun, jadi pengguna mana pun
 * tidak bisa mencabut sesi orang lain (DoS sesi). Jalur suspend anggota
 * memakai `admin.auth.admin.signOut` langsung di `suspendMember` (setelah
 * cek manageMembers + target bukan Owner) — bukan lewat fungsi ini.
 */
export async function revokeAllSessions(): Promise<
  ActionResult<{ revoked: boolean }>
> {
  try {
    const user = await requireUser();
    const rl = await checkRateLimit(
      `revoke-sessions:${user.id}`,
      RATE_LIMITS.revokeSessions.limit,
      RATE_LIMITS.revokeSessions.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.signOut(user.id, "global");
    if (error) throw new Error("UNKNOWN");
    return ok({ revoked: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** MFA TOTP — mulai enrollment (mengembalikan factorId + URI QR). */
export async function enableMfa(): Promise<
  ActionResult<{ factorId: string; totpUri: string }>
> {
  try {
    await requireUser();
    const supabase = await createClient();
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Kadesa TOTP",
    });
    if (error || !data) throw new Error("UNKNOWN");
    return ok({ factorId: data.id, totpUri: data.totp.uri });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** MFA TOTP — verifikasi kode 6 digit (challenge + verify). */
export async function verifyMfa(
  input: VerifyMfaInput,
): Promise<ActionResult<{ verified: boolean }>> {
  const parsed = verifyMfaSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    await requireUser();
    const supabase = await createClient();
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp?.find(
      (f) => (f.status as string) === "unverified",
    );
    if (!factor) throw new Error("VALIDATION");
    const { data: challenge, error: challengeError } =
      await supabase.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError || !challenge) throw new Error("UNKNOWN");
    const { error } = await supabase.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.id,
      code: parsed.data.code,
    });
    if (error) throw new Error("VALIDATION");
    const user = await requireUser();
    await writePlatformAuditLog({
      actorUserId: user.id,
      action: "mfa_enabled",
      entityType: "mfa_factor",
      entityId: factor.id,
    });
    return ok({ verified: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * MFA TOTP — nonaktifkan. S-09: WAJIB sesi AAL2 + kode TOTP saat itu —
 * sesi AAL1 curian tidak lagi bisa mematikan MFA korban. UI wajib
 * meminta kode 6 digit sebelum memanggil (lihat settings-forms).
 */
export async function disableMfa(
  input: VerifyMfaInput,
): Promise<ActionResult<{ disabled: boolean }>> {
  const parsed = verifyMfaSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const user = await requireUser();
    await requireAal2();
    const supabase = await createClient();
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp?.find((f) => f.status === "verified");
    if (!factor) throw new Error("VALIDATION");
    // Bukti kepemilikan authenticator saat ini sebelum unenroll.
    const { data: challenge, error: challengeError } =
      await supabase.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError || !challenge) throw new Error("UNKNOWN");
    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.id,
      code: parsed.data.code,
    });
    if (verifyError) throw new Error("VALIDATION");
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) throw new Error("UNKNOWN");
    await writePlatformAuditLog({
      actorUserId: user.id,
      action: "mfa_disabled",
      entityType: "mfa_factor",
      entityId: factor.id,
    });
    return ok({ disabled: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/** Keluar — hapus sesi server-side, lalu ke /login. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
