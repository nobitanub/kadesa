import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { getMySubscriptions } from "@/modules/billing/actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatRupiah, formatTanggal } from "@/lib/utils";

const STATUS_LABEL: Record<string, string> = {
  pending_payment: "Menunggu pembayaran",
  active: "Aktif",
  expired: "Berakhir",
  suspended: "Ditangguhkan",
  cancelled: "Dibatalkan",
};

/** Langganan — ringkasan langganan workspace. Harga hanya di sini, bukan di dashboard. */
export default async function BillingPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const result = await getMySubscriptions(ctx.workspaceId);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Langganan</h1>
        <p className="text-sm text-ink-muted">Status langganan dan riwayat pembayaran workspace.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">
          {result.error.message} — hanya Pemilik workspace atau anggota dengan akses billing yang bisa melihat halaman ini.
        </p>
      ) : result.data.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <p className="font-semibold text-navy">Belum ada langganan</p>
            <p className="text-sm text-ink-muted">
              Workspace ini belum berlangganan. Fitur tulis operasional membutuhkan langganan aktif;
              baca dan halaman billing tetap bisa diakses.
            </p>
            {ctx.role === "owner" ? (
              <Button asChild><Link href="/billing/paket">Lihat paket</Link></Button>
            ) : (
              <p className="text-sm text-ink-muted">Hanya Pemilik workspace yang bisa membeli paket.</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.data.map((s) => (
            <Card key={s.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold text-navy">{s.planName}</p>
                  <p className="text-sm text-ink-muted">
                    {formatRupiah(s.amountIdr)}
                    {s.contractEndsAt ? ` · berakhir ${formatTanggal(s.contractEndsAt)}` : ""}
                  </p>
                  {s.status === "expired" || s.status === "suspended" ? (
                    <p className="mt-1 text-sm text-ink-muted">
                      Data workspace tetap tersimpan dan tidak dihapus.
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={s.status === "active" ? "success" : s.status === "pending_payment" ? "warning" : "secondary"}>
                    {STATUS_LABEL[s.status] ?? s.status}
                  </Badge>
                  {s.status === "pending_payment" ? (
                    <Button asChild size="sm"><Link href={`/billing/checkout/${s.id}`}>Lanjut bayar</Link></Button>
                  ) : (
                    <Button asChild size="sm" variant="outline"><Link href={`/billing/langganan/${s.id}`}>Detail</Link></Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          <div className="flex flex-wrap gap-2">
            {ctx.role === "owner" ? (
              <Button asChild variant="outline"><Link href="/billing/paket">Lihat paket</Link></Button>
            ) : null}
            <Button asChild variant="outline"><Link href="/billing/riwayat">Riwayat pembayaran</Link></Button>
          </div>
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Catatan</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-ink-muted">
            Pembayaran dilakukan manual via transfer dan diverifikasi operator. Masa aktif
            berakhir tidak pernah menghapus data workspace.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
