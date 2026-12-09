import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/lib/auth/session";
import { mustChangePassword } from "@/lib/auth/actions";
import { resolveActiveWorkspace } from "@/lib/auth/active-workspace";
import { getWorkspace } from "@/modules/workspace/actions";
import { isPlatformOperator } from "@/lib/entitlements/operator";

/**
 * Layout area aplikasi (butuh login) — F1 (G3-R04).
 * Workspace aktif eksplisit dari profiles.active_workspace_id
 * (resolveActiveWorkspace, server-side, lintas perangkat) — bukan
 * keanggotaan pertama. Menu operator diteruskan bila pengguna
 * platform_admin.
 */
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser().catch(() => null);
  if (!user) redirect("/login");
  // Kata sandi sementara wajib diganti sebelum memakai aplikasi.
  if (await mustChangePassword(user.id)) redirect("/ganti-kata-sandi");

  const resolved = await resolveActiveWorkspace(user.id).catch(() => null);
  const ws = resolved
    ? await getWorkspace(resolved.workspaceId).catch(() => null)
    : null;
  const operator = await isPlatformOperator(user.id).catch(() => false);

  return (
    <AppShell
      userEmail={user.email ?? ""}
      workspaceId={resolved?.workspaceId}
      workspaceName={ws && ws.ok ? ws.data.name : "Workspace"}
      isPlatformOperator={operator}
    >
      {children}
    </AppShell>
  );
}
