import { requireUser } from "@/lib/auth/session";
import { resolveActiveWorkspace } from "@/lib/auth/active-workspace";
import { getWorkspace } from "@/modules/workspace/actions";
import { getEntitlementStatus } from "@/lib/entitlements/guard";
import type { Role } from "@/lib/permissions/roles";

/**
 * Konteks aplikasi untuk Server Component halaman (Gate 3, F1).
 * Resolve workspace aktif eksplisit (G3-R04) + nama workspace + peran +
 * status entitlement — sekali panggil, dipakai semua halaman (app).
 * Mengembalikan null bila belum login / belum punya workspace aktif.
 */
export interface AppContext {
  userId: string;
  userEmail: string;
  workspaceId: string;
  workspaceName: string;
  role: Role;
  hasEntitlement: boolean;
  entitlementExpiresAt: string | null;
}

export async function getAppContext(): Promise<AppContext | null> {
  const user = await requireUser().catch(() => null);
  if (!user) return null;
  const resolved = await resolveActiveWorkspace(user.id).catch(() => null);
  if (!resolved) return null;
  const [ws, entitlement] = await Promise.all([
    getWorkspace(resolved.workspaceId).catch(() => null),
    getEntitlementStatus(resolved.workspaceId).catch(() => null),
  ]);
  return {
    userId: user.id,
    userEmail: user.email ?? "",
    workspaceId: resolved.workspaceId,
    workspaceName: ws && ws.ok ? ws.data.name : "Workspace",
    role: resolved.role as Role,
    hasEntitlement: entitlement?.hasEntitlement ?? false,
    entitlementExpiresAt: entitlement?.expiresAt ?? null,
  };
}
