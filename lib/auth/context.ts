import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, requireUser } from "@/lib/auth/session";
import {
  hasCapability,
  type Capability,
  type Role,
} from "@/lib/permissions/roles";
import type { User } from "@supabase/supabase-js";

/**
 * Konteks workspace server-side — SATU-SATUNYA cara aksi mendapatkan
 * workspace_id/role/actor. `workspaceId` di sini berasal dari pemanggil
 * server (layout / resolveActiveWorkspace), TIDAK PERNAH dari payload
 * client yang tidak tervalidasi. Melempar Error(kode kanonik) bila
 * sesi/membership/kapabilitas tidak memenuhi syarat; pemanggil mengubah
 * via failFromThrown().
 */
export interface WorkspaceContext {
  user: User;
  role: Role;
  supabase: Awaited<ReturnType<typeof createClient>>;
}

export async function requireMembership(
  workspaceId: string,
  capability?: Capability,
): Promise<WorkspaceContext> {
  const user = await requireUser();
  const supabase = await createClient();
  // Kata sandi sementara wajib diganti dulu — semua aksi workspace
  // tertutup sampai flag dibersihkan (layout mengarahkan ke
  // /ganti-kata-sandi; ini penegakan server-side-nya).
  const { data: profile } = await supabase
    .from("profiles")
    .select("must_change_password")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.must_change_password) throw new Error("FORBIDDEN");
  const { data: membership, error } = await supabase
    .from("memberships")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error || !membership) throw new Error("FORBIDDEN");
  const role = membership.role as Role;
  if (capability && !hasCapability(role, capability)) {
    throw new Error("FORBIDDEN");
  }
  return { user, role, supabase };
}

/** Apakah user anggota aktif workspace (tanpa melempar). */
export async function isActiveMember(
  workspaceId: string,
  userId?: string,
): Promise<{ isMember: boolean; role: Role | null }> {
  const user = userId ? null : await getCurrentUser();
  const id = userId ?? user?.id;
  if (!id) return { isMember: false, role: null };
  const supabase = await createClient();
  const { data } = await supabase
    .from("memberships")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", id)
    .eq("status", "active")
    .maybeSingle();
  if (!data) return { isMember: false, role: null };
  return { isMember: true, role: data.role as Role };
}

/** Apakah user Owner workspace (dipakai aksi billing — pembayaran = Owner). */
export async function requireWorkspaceOwner(
  workspaceId: string,
): Promise<WorkspaceContext> {
  const ctx = await requireMembership(workspaceId);
  if (ctx.role !== "owner") throw new Error("FORBIDDEN");
  return ctx;
}
