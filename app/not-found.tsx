import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-page px-4 text-center">
      <p className="text-sm font-semibold text-action">404</p>
      <h1 className="text-2xl font-bold text-navy">Halaman tidak ditemukan</h1>
      <p className="max-w-sm text-sm text-ink-muted">
        Halaman yang Anda cari tidak ada atau sudah dipindahkan.
      </p>
      <Button asChild>
        <Link href="/dashboard">Kembali ke Beranda</Link>
      </Button>
    </main>
  );
}
