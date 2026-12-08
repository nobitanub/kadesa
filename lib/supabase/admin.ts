import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Satu-satunya factory client service-role (ADR 0004, G3-R05).
 * Server-only. Satu-satunya file yang boleh memanggil
 * `env.serviceRoleKey()`. TIDAK PERNAH diimpor Client Component
 * (ditegakkan boundaries R5). Service-role melewati RLS — pemakaian
 * harus selalu didahului cek sesi/membership/role server-side.
 */
export function createAdminClient() {
  return createSupabaseClient(env.supabase.url(), env.supabase.serviceRoleKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
