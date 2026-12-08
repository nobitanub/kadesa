import { createBrowserClient } from "@supabase/ssr";
import { env } from "@/lib/env";

/**
 * Supabase client untuk browser — HANYA anon key.
 * Auth cookie-based; token TIDAK PERNAH disimpan di localStorage (A5 T-7).
 * Dipakai hanya untuk operasi client yang eksplisit aman (mis. dengar
 * perubahan auth). Semua baca/tulis data lewat Server Components/Actions.
 */
export function createClient() {
  return createBrowserClient(env.supabase.url(), env.supabase.anonKey());
}
