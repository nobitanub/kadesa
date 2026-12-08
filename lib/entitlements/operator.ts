import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Scope operator platform (G3-R08, ADR 0013). Operator platform BUKAN
 * peran workspace — diperiksa lewat `platform_admins` (service-role),
 * bukan lewat memberships/matriks G1-R05.
 * Scope: billing_verify | billing_approve | price_publish | platform_admin.
 */
export type PlatformScope =
  | "billing_verify"
  | "billing_approve"
  | "price_publish"
  | "platform_admin";

export async function hasPlatformScope(
  userId: string,
  scope: PlatformScope,
): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .eq("scope", scope)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) return false;
  return data !== null;
}

export async function isPlatformOperator(userId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}

/** Melempar Error("FORBIDDEN") bila user tidak memegang scope itu. */
export async function requirePlatformScope(
  userId: string,
  scope: PlatformScope,
): Promise<void> {
  if (!(await hasPlatformScope(userId, scope))) {
    throw new Error("FORBIDDEN");
  }
}

/**
 * Scope penyetuju aktivasi menurut ambang dual-control Rp1.000.000
 * (G3-R08): di bawah ambang, operator kedua boleh scope billing_verify
 * ATAU billing_approve; di atas ambang, wajib billing_approve.
 * Logika murni (diuji unit).
 */
export const DUAL_CONTROL_THRESHOLD_IDR = 1_000_000;

export function approverScopeAllowed(
  amountIdr: number,
  approverScope: PlatformScope,
): boolean {
  if (amountIdr >= DUAL_CONTROL_THRESHOLD_IDR) {
    return approverScope === "billing_approve";
  }
  return approverScope === "billing_verify" || approverScope === "billing_approve";
}
