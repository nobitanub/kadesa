import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { listMyWorkspaces } from "@/modules/workspace/actions";
import { OpenWorkspaceButton } from "@/components/workspace/open-workspace-button";

/**
 * Pilih workspace (pengguna bisa anggota di lebih dari satu workspace).
 * Daftar dimuat server-side dari keanggotaan pengguna — bukan dari
 * payload client (ADR 0003).
 */
export default async function WorkspaceSelectPage() {
  const result = await listMyWorkspaces();
  const workspaces = result.ok ? result.data : [];

  return (
    <div className="mx-auto w-full max-w-lg space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Pilih workspace</h1>
        <p className="text-sm text-ink-muted">
          Anda tergabung di {workspaces.length} workspace.
        </p>
      </header>

      {workspaces.length === 0 ? (
        <EmptyState
          title="Belum ada workspace"
          description="Anda belum tergabung di workspace mana pun. Buat workspace baru, atau minta pemilik workspace membuatkan akun anggota untuk Anda."
          action={
            <Button asChild>
              <Link href="/workspace/setup">Buat workspace</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {workspaces.map((ws) => (
            <Card key={ws.id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold text-navy">{ws.name}</p>
                  <p className="text-xs text-ink-muted">Peran: {ws.role}</p>
                </div>
                <OpenWorkspaceButton workspaceId={ws.id} />
              </CardContent>
            </Card>
          ))}
          <Button asChild variant="outline" className="w-full">
            <Link href="/workspace/setup">+ Buat workspace baru</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
