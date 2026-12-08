import { InviteAcceptForm } from "@/components/auth/invite-accept-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * S03 — Terima undangan (token).
 * Token TIDAK pernah dipercaya dari client: validasi + penukaran token
 * dilakukan server-side di Server Action `acceptInvitation`
 * (modules/workspace/actions.ts). Token tidak ditampilkan kembali di UI.
 */
export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Terima undangan tim</CardTitle>
        <CardDescription>
          Anda diundang bergabung ke sebuah workspace Kadesa. Buat kata sandi
          untuk mengaktifkan akun Anda.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <InviteAcceptForm token={token} />
      </CardContent>
    </Card>
  );
}
