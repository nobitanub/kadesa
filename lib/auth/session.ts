import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * Sesi pengguna saat ini (server-side, dari cookie — bukan dari payload).
 * `workspace_id`/role/actor TIDAK PERNAH dipercaya dari payload client
 * (ADR 0003): keanggotaan selalu di-resolve server-side dari sesi.
 */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

/** Seperti getCurrentUser, tapi melempar bila belum login. */
export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

/**
 * AAL2 (G3-R20): dipakai aksi operator billing + S18. Mengembalikan true
 * bila sesi saat ini sudah MFA (assurance level aal2).
 */
export async function requireAal2(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel !== "aal2") throw new Error("FORBIDDEN");
}
