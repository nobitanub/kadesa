import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { BottomNav } from "./bottom-nav";

/**
 * Shell aplikasi: sidebar desktop + topbar + bottom nav mobile.
 * Konten utama max-width untuk dashboard operasional yang padat.
 */
export function AppShell({
  children,
  userEmail,
  workspaceId,
  workspaceName,
}: Readonly<{
  children: React.ReactNode;
  userEmail: string;
  workspaceId?: string;
  workspaceName?: string;
}>) {
  return (
    <div className="flex min-h-screen bg-page">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          userEmail={userEmail}
          workspaceId={workspaceId}
          workspaceName={workspaceName}
        />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 pb-24 md:px-6 md:pb-8">
          {children}
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
