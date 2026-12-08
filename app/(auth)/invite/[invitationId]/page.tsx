import Link from "next/link";
import { InviteAcceptForm } from "@/components/auth/invite-accept-form";
import { getInvitationPublic } from "@/lib/auth/actions";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROLE_LABELS } from "@/lib/permissions/roles";
import { formatTanggal } from "@/lib/utils";

/**
 * S03 — Terima undangan (G3-R07): rute memakai invitation_id, bukan
 * token mentah. Tautan di email adalah tautan konfirmasi Supabase;
 * token_hash tidak pernah muncul di URL. Halaman menampilkan workspace,
 * peran, email tersamar, dan kedaluwarsa dari getInvitationPublic.
 */
export default async function InvitePage({
  params,
}: {
  params: Promise<{ invitationId: string }>;
}) {
  const { invitationId } = await params;
  const result = await getInvitationPublic(invitationId);

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Terima undangan tim</CardTitle>
        <CardDescription>
          Anda diundang bergabung ke sebuah workspace Kadesa. Terima atau
          tolak undangan ini setelah masuk.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!result.ok ? (
          <p role="alert" className="text-sm text-danger">
            Undangan tidak ditemukan atau tidak berlaku. Minta pengirim mengirim undangan baru.
          </p>
        ) : (
          <>
            <dl className="space-y-1 text-sm">
              <div className="flex gap-2"><dt className="text-ink-muted">Workspace:</dt><dd className="font-semibold text-navy">{result.data.workspaceName}</dd></div>
              <div className="flex gap-2"><dt className="text-ink-muted">Peran:</dt><dd className="text-ink">{ROLE_LABELS[result.data.role as keyof typeof ROLE_LABELS] ?? result.data.role}</dd></div>
              <div className="flex gap-2"><dt className="text-ink-muted">Untuk email:</dt><dd className="text-ink">{result.data.emailMasked}</dd></div>
              <div className="flex gap-2"><dt className="text-ink-muted">Status:</dt><dd className="text-ink">{result.data.status}</dd></div>
              <div className="flex gap-2"><dt className="text-ink-muted">Kedaluarsa:</dt><dd className="text-ink">{formatTanggal(result.data.expiresAt)}</dd></div>
            </dl>
            {result.data.status === "pending" ? (
              <InviteAcceptForm invitationId={invitationId} />
            ) : result.data.status === "expired" ? (
              <p role="alert" className="text-sm text-danger">Undangan kedaluwarsa — minta undangan baru dari pemilik workspace.</p>
            ) : result.data.status === "accepted" ? (
              <p role="status" className="text-sm text-success">
                Undangan ini sudah diterima. <Link href="/login" className="font-semibold underline underline-offset-4">Masuk ke dashboard →</Link>
              </p>
            ) : (
              <p className="text-sm text-ink-muted">Undangan ini sudah tidak berlaku ({result.data.status}).</p>
            )}
            <p className="text-xs text-ink-muted">
              Belum masuk? <Link href="/login" className="font-semibold text-action underline-offset-4 hover:underline">Masuk dulu</Link> dengan
              email yang diundang, lalu buka tautan ini lagi.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
