import { WorkspaceSetupForm } from "@/components/auth/workspace-setup-form";
import { SetupProgress } from "@/components/candidate/setup-progress";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Setup workspace baru (langkah 1 dari panduan 3 langkah).
 * Server Action: `createWorkspace` (modules/workspace/actions.ts).
 * `workspace_id` tidak pernah dipercaya dari payload client (ADR 0003/0004).
 */
export default function WorkspaceSetupPage() {
  return (
    <div className="mx-auto w-full max-w-lg space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Buat workspace</h1>
        <p className="text-sm text-ink-muted">
          Workspace adalah ruang kerja tim Anda — satu workspace untuk satu
          calon dan tim intinya.
        </p>
      </header>
      <SetupProgress current={1} hasEntitlement={false} />
      <Card>
        <CardHeader>
          <CardTitle>Nama workspace</CardTitle>
          <CardDescription>
            Biasanya nama desa. Bisa diubah nanti oleh pemilik workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <WorkspaceSetupForm />
        </CardContent>
      </Card>
    </div>
  );
}
