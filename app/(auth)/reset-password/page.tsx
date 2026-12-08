import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * S02 — Reset password via Supabase Auth.
 * Alur: minta tautan reset lewat email, lalu atur kata sandi baru.
 * (Tahap Gate 2: form permintaan tautan; layar "atur kata sandi baru"
 * mengikuti callback Supabase Auth di Gate 2/3.)
 */
export default function ResetPasswordPage() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Reset kata sandi</CardTitle>
        <CardDescription>
          Masukkan email akun Anda. Kami akan mengirim tautan untuk mengatur
          kata sandi baru.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ResetPasswordForm />
      </CardContent>
    </Card>
  );
}
