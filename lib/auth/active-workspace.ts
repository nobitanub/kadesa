import { createClient } from "@/lib/supabase/server";

/**
 * Workspace aktif eksplisit (G3-R04): disimpan di
 * `profiles.active_workspace_id` (server-side, lintas perangkat),
 * bukan cookie/localStorage. Resolve: nilai profil → validasi membership
 * aktif → pakai. Bila null/invalid/bukan anggota → fallback keanggotaan
 * pertama (urutan created_at membership menaik) + tulis kembali nilai
 * fallback ke profil (perbaikan otomatis; bila tulis gagal, lanjut
 * dengan nilai fallback tanpa error — layout tidak boleh gagal karena
 * perbaikan preferensi).
 */
export interface ResolvedWorkspace {
  workspaceId: string;
  role: string;
}

export async function resolveActiveWorkspace(
  userId: string,
): Promise<ResolvedWorkspace | null> {
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("active_workspace_id")
    .eq("id", userId)
    .maybeSingle();
  const preferred = (profile?.active_workspace_id as string | null) ?? null;

  const { data: memberships } = await supabase
    .from("memberships")
    .select("workspace_id, role")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true });
  const list = (memberships ?? []) as { workspace_id: string; role: string }[];
  if (list.length === 0) return null;

  const match = preferred
    ? list.find((m) => m.workspace_id === preferred)
    : undefined;
  const chosen = match ?? list[0];
  if (!match && preferred !== chosen.workspace_id) {
    // Perbaikan tulis (fire-and-forget): jangan gagalkan resolve.
    try {
      await supabase
        .from("profiles")
        .update({ active_workspace_id: chosen.workspace_id })
        .eq("id", userId);
    } catch {
      // Abaikan — nilai fallback tetap dipakai.
    }
  }
  return { workspaceId: chosen.workspace_id, role: chosen.role };
}
