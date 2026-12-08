import { requireMembership, type WorkspaceContext } from "@/lib/auth/context";
import { getEntitlementStatus, isSetupAllowed } from "@/lib/entitlements/guard";
import type { Capability } from "@/lib/permissions/roles";

/**
 * Konteks tulis domain (urutan §1.3): sesi → membership aktif →
 * kapabilitas → entitlement (kecuali allowlist setup) → Zod → eksekusi.
 * Melempar Error(kode kanonik); pemanggil mengubah via failFromThrown().
 */
export async function requireWriteContext(
  workspaceId: string,
  capability: Capability,
  actionName: string,
): Promise<WorkspaceContext> {
  const ctx = await requireMembership(workspaceId, capability);
  if (!isSetupAllowed(actionName)) {
    const status = await getEntitlementStatus(workspaceId);
    if (!status.hasEntitlement) throw new Error("SUBSCRIPTION_REQUIRED");
  }
  return ctx;
}

/** Apakah user_id anggota AKTIF workspace (dipakai validasi assignee/PIC). */
export async function isActiveMemberId(
  supabase: WorkspaceContext["supabase"],
  workspaceId: string,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("memberships")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return data !== null;
}
