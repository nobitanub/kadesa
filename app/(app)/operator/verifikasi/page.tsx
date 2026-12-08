import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { listPendingVerifications } from "@/modules/billing/operator-actions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatRupiah, formatTanggal, formatJam } from "@/lib/utils";

/**
 * Operator — antrean verifikasi pembayaran manual. Hanya platform_admins
 * (scope billing_verify/billing_approve) + AAL2; server menegakkan.
 * Operator tidak pernah membaca data operasional workspace customer.
 */
export default async function OperatorVerifikasiPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const result = await listPendingVerifications({});
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Verifikasi pembayaran</h1>
        <p className="text-sm text-ink-muted">
          Antrean pembayaran manual yang menunggu verifikasi operator. Dual-control:
          verifikator tidak boleh menjadi approver yang sama.
        </p>
      </header>
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">
          {result.error.message} — halaman ini hanya untuk operator platform (AAL2 wajib).
        </p>
      ) : result.data.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <p className="font-semibold text-navy">Antrean kosong</p>
            <p className="text-sm text-ink-muted">Tidak ada pembayaran yang menunggu verifikasi.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.data.map((p) => (
            <Card key={p.paymentId}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold text-navy">{p.invoiceNumber} · {formatRupiah(p.amount)}</p>
                  <p className="text-sm text-ink-muted">
                    {formatTanggal(p.createdAt)} · {formatJam(p.createdAt)}
                    {p.bankReferenceNote ? ` · ref: ${p.bankReferenceNote}` : ""}
                    {p.proofStoragePath ? " · bukti terlampir" : " · tanpa bukti"}
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link href={`/operator/verifikasi/${p.paymentId}`}>Periksa</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
