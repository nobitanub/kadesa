import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { mustChangePassword } from "@/lib/auth/actions";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { LogoutButton } from "@/components/auth/logout-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Wajib ganti kata sandi sementara (anggota baru / baru di-reset).
 * Di luar layout (app) supaya tidak loop redirect; layout (app)
 * mengarahkan pengguna ber-flag must_change_password ke sini.
 */
export default async function GantiKataSandiPage() {
  const user = await requireUser().catch(() => null);
  if (!user) redirect("/login");
  if (!(await mustChangePassword(user.id))) redirect("/dashboard");
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Buat kata sandi sendiri</CardTitle>
        <CardDescription>
          Kata sandi sementara dari pemilik workspace hanya untuk masuk
          pertama kali. Buat kata sandi Anda sendiri sekarang — setelah
          ini hanya Anda yang tahu.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ChangePasswordForm />
        <div className="flex justify-center">
          <LogoutButton />
        </div>
      </CardContent>
    </Card>
  );
}
