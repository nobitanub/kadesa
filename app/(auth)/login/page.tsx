import { LoginForm } from "@/components/auth/login-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * S01 — Login. Login sungguhan via Supabase Auth (email/username + kata sandi).
 * Form login palsu dilarang (Gate 1 §1.5 butir 3).
 * Tidak ada mode demo di produksi (G1-R16 / ADR 0008 draft).
 */
export default function LoginPage() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Masuk ke Kadesa</CardTitle>
        <CardDescription>
          Pemilik masuk dengan email. Anggota tim masuk dengan username dari pemilik workspace.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <LoginForm />
      </CardContent>
    </Card>
  );
}
