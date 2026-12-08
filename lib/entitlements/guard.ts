import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/session";
import type { Role } from "@/lib/permissions/roles";

/**
 * Entitlement guard (G3-R05, ADR 0012) — SATU-SATUNYA penegakan entitlement.
 * Registry `modules/platform/registry.ts` hanya katalog statis; flag UI
 * bukan kontrol keamanan. Guard ini dipanggil setiap aksi tulis Gate 3
 * (kecuali allowlist setup) + per-op syncPush.
 *
 * Urutan: sesi → membership aktif → workspace_modules[module].status
 * 'active' → module_entitlements[module] 'active' + expires_at > now.
 * Tanpa baris modul / tanpa entitlement = fail-closed SUBSCRIPTION_REQUIRED.
 * Governance tanpa baris = terkunci.
 */

export type ModuleKey = "candidate" | "governance";

/** Tulis yang diizinkan TANPA entitlement (nilai kerja G2-Q1, §7.2). */
export const SETUP_ALLOWLIST: ReadonlySet<string> = new Set([
  "createWorkspace",
  "setActiveWorkspace",
  "updateCandidateProfile",
  "upsertVisionMissionItem",
  "reorderVisionMissionItems",
  "deleteVisionMissionItem",
  "updateWorkspaceSettings",
  "createManualCheckout",
  "createPaymentProofUploadUrl",
  "completePaymentProofUpload",
  "cancelManualCheckout",
  "transferWorkspaceOwnership",
  "exportOperationalReport",
]);

export function isSetupAllowed(actionName: string): boolean {
  return SETUP_ALLOWLIST.has(actionName);
}

export interface EntitlementInput {
  moduleStatus?: string | null;
  entitlementStatus?: string | null;
  expiresAt?: string | null;
  now?: Date;
}

/** Logika murni (diuji unit): tanpa baris = tidak aktif, fail-closed. */
export function evaluateEntitlement(input: EntitlementInput): {
  hasEntitlement: boolean;
  reason: "no_module_row" | "module_not_active" | "no_entitlement" | "entitlement_not_active" | "expired" | "active";
} {
  const now = input.now ?? new Date();
  if (input.moduleStatus === undefined || input.moduleStatus === null) {
    return { hasEntitlement: false, reason: "no_module_row" };
  }
  if (input.moduleStatus !== "active") {
    return { hasEntitlement: false, reason: "module_not_active" };
  }
  if (input.entitlementStatus === undefined || input.entitlementStatus === null) {
    return { hasEntitlement: false, reason: "no_entitlement" };
  }
  if (input.entitlementStatus !== "active") {
    return { hasEntitlement: false, reason: "entitlement_not_active" };
  }
  if (input.expiresAt && new Date(input.expiresAt).getTime() <= now.getTime()) {
    return { hasEntitlement: false, reason: "expired" };
  }
  return { hasEntitlement: true, reason: "active" };
}

export interface EntitlementStatus {
  hasEntitlement: boolean;
  moduleStatus: string | null;
  entitlementStatus: string | null;
  expiresAt: string | null;
}

/** Baca status entitlement (untuk UI: banner + sembunyikan tombol tulis). */
export async function getEntitlementStatus(
  workspaceId: string,
  moduleKey: ModuleKey = "candidate",
): Promise<EntitlementStatus> {
  const supabase = await createClient();
  const [moduleRow, entitlementRow] = await Promise.all([
    supabase
      .from("workspace_modules")
      .select("status")
      .eq("workspace_id", workspaceId)
      .eq("module_key", moduleKey)
      .maybeSingle(),
    supabase
      .from("module_entitlements")
      .select("status, expires_at")
      .eq("workspace_id", workspaceId)
      .eq("module_key", moduleKey)
      .maybeSingle(),
  ]);
  const moduleStatus = (moduleRow.data?.status as string | null) ?? null;
  const entitlementStatus = (entitlementRow.data?.status as string | null) ?? null;
  const expiresAt = (entitlementRow.data?.expires_at as string | null) ?? null;
  const verdict = evaluateEntitlement({ moduleStatus, entitlementStatus, expiresAt });
  return { hasEntitlement: verdict.hasEntitlement, moduleStatus, entitlementStatus, expiresAt };
}

/**
 * Guard tulis: melempar Error("UNAUTHENTICATED" | "FORBIDDEN" |
 * "SUBSCRIPTION_REQUIRED"). Pemanggil mengubahnya via failFromThrown().
 * Membership dibaca di sini supaya pesan membedakan "bukan hak peran"
 * (FORBIDDEN, dicek pemanggil via capability) dari "belum berlangganan".
 */
export async function requireEntitlement(
  workspaceId: string,
  moduleKey: ModuleKey = "candidate",
): Promise<{ user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>; role: Role }> {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  const supabase = await createClient();
  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (!membership) throw new Error("FORBIDDEN");
  const status = await getEntitlementStatus(workspaceId, moduleKey);
  if (!status.hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
  return { user, role: membership.role as Role };
}
