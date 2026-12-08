"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  acceptInviteSchema,
  loginSchema,
  requestResetSchema,
  type AcceptInviteInput,
  type LoginInput,
  type RequestResetInput,
} from "@/lib/validations/auth";
import { env } from "@/lib/env";

/**
 * S01 — Masuk dengan email + kata sandi (Supabase Auth).
 * Sesi cookie-based SSR; token tidak pernah ke localStorage (A5 T-7).
 */
export async function signIn(
  input: LoginInput,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Periksa kembali isian Anda.", parsed.error.flatten().fieldErrors);
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return fail("UNAUTHENTICATED", "Email atau kata sandi salah.");
  }
  return ok({ redirectTo: "/dashboard" });
}

/** S02 — Minta tautan reset password lewat email. */
export async function requestPasswordReset(
  input: RequestResetInput,
): Promise<ActionResult<{ sent: boolean }>> {
  const parsed = requestResetSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Periksa kembali isian Anda.", parsed.error.flatten().fieldErrors);
  }
  const supabase = await createClient();
  // Pesan sukses generik: jangan bocorkan apakah email terdaftar.
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${env.appUrl()}/reset-password`,
  });
  return ok({ sent: true });
}

/** S03 — Terima undangan bertoken (server-side). */
export async function acceptInvitation(
  input: AcceptInviteInput,
): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Periksa kembali isian Anda.", parsed.error.flatten().fieldErrors);
  }
  // TODO Gate 2 (backend): tukar token undangan lewat `invitations`
  // (token_hash, expires_at) + buat akun + membership — SEMUA server-side.
  // Token TIDAK PERNAH divalidasi di client.
  void parsed.data;
  return fail(
    "NOT_IMPLEMENTED",
    "Penerimaan undangan belum aktif — diselesaikan bersama skema invitations di Gate 2.",
  );
}

/** Keluar — hapus sesi server-side, lalu ke /login. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
