import Link from "next/link";

/**
 * Banner entitlement (G3-R05, nilai kerja G2-Q1): tampil di halaman
 * operasional bila langganan belum aktif. Tulis diblokir server
 * (SUBSCRIPTION_REQUIRED); banner hanya penjelas + arah ke halaman
 * Langganan. Bukan pengganti guard server.
 */
export function EntitlementBanner({
  hasEntitlement,
  expiresAt,
}: {
  hasEntitlement: boolean;
  expiresAt?: string | null;
}) {
  if (hasEntitlement) return null;
  return (
    <div
      role="status"
      className="mb-5 rounded-xl border border-warning/40 bg-warning/10 p-4"
    >
      <p className="font-semibold text-navy">Langganan belum aktif — penulisan diblokir</p>
      <p className="mt-1 text-sm text-ink-muted">
        Anda masih bisa membaca data dan melengkapi profil draf. Selesaikan
        pembayaran untuk membuka pembuatan program, agenda, tugas, dan dokumen.
        {expiresAt
          ? ` Masa aktif terakhir berakhir ${new Date(expiresAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })}.`
          : ""}
      </p>
      <Link
        href="/billing/paket"
        className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-action underline-offset-4 hover:underline"
      >
        Buka halaman Langganan →
      </Link>
    </div>
  );
}
