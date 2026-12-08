import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { listSubscriptionPlans } from "@/modules/billing/actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatRupiah } from "@/lib/utils";

/** Katalog paket — harga terkunci dari DB (subscription_price_versions is_current). */
export default async function PaketPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const result = await listSubscriptionPlans();
  const plans = result.ok ? result.data : [];
  const candidate = plans.filter((p) => p.moduleType === "candidate");
  const governance = plans.filter((p) => p.moduleType === "village_governance");
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Paket</h1>
        <p className="text-sm text-ink-muted">Paket Modul Calon — pembayaran manual via transfer, diverifikasi operator.</p>
      </header>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {candidate.map((p) => (
              <Card key={p.id}>
                <CardHeader>
                  <CardTitle>{p.planName}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-2xl font-bold text-navy">{formatRupiah(p.totalAmount)}</p>
                  <p className="text-sm text-ink-muted">
                    {p.durationMonths} bulan · dibayar di muka · masa aktif mulai saat pembayaran sudah diverifikasi operator.
                  </p>
                  {ctx.role === "owner" ? (
                    <Button asChild><Link href={`/billing/checkout?plan=${p.id}`}>Pilih paket ini</Link></Button>
                  ) : (
                    <p className="text-sm text-ink-muted">Hanya Pemilik workspace yang bisa membeli paket.</p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
          {candidate.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada paket Calon yang aktif.</p>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Modul Kepala Desa (Governance)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant="secondary">Terkunci — hanya skema</Badge>
              </div>
              {governance.length > 0 ? (
                <ul className="space-y-1 text-sm">
                  {governance.map((p) => (
                    <li key={p.id} className="flex justify-between gap-3">
                      <span>{p.planName} · {p.durationMonths} bulan</span>
                      <span className="font-semibold text-navy">
                        {formatRupiah(p.totalAmount)}
                        {p.installmentAmount ? ` atau 12×${formatRupiah(p.installmentAmount)}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="text-sm text-ink-muted">
                Paket Kepala Desa tersedia pasca-MVP dan belum bisa dibeli. Total komitmen skema
                Rp4.200.000 (12×Rp350.000) atau Rp3.600.000 per tahun.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
