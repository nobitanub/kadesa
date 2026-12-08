import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";

/**
 * Placeholder jujur untuk halaman Gate 3: bukan halaman MVP, hanya
 * penanda rute agar navigasi shell lengkap dan tidak 404.
 */
export function PlaceholderPage({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">{title}</h1>
      </header>
      <EmptyState
        title="Segera hadir di Gate 3"
        description={description}
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard">Kembali ke Beranda</Link>
          </Button>
        }
      />
    </div>
  );
}
