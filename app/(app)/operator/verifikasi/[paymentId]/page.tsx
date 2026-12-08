import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getPaymentDetailForOperator } from "@/modules/billing/operator-actions";
import { OperatorPaymentActions } from "@/components/operator/operator-payment-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatRupiah } from "@/lib/utils";

/** Detail pembayaran untuk operator: bukti, status, aksi dual-control. */
export default async function OperatorPaymentDetailPage({
  params,
}: {
  params: Promise<{ paymentId: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const { paymentId } = await params;
  const result = await getPaymentDetailForOperator(paymentId);
  if (!result.ok) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-bold text-navy">Detail pembayaran</h1>
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      </div>
    );
  }
  const p = result.data;
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Pembayaran {p.invoiceNumber}</h1>
        <p className="text-sm text-ink-muted">{formatRupiah(p.amount)} · langganan {p.subscriptionId}</p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>Detail</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Status verifikasi</span><Badge variant={p.verificationStatus === "verified" ? "success" : p.verificationStatus === "rejected" ? "destructive" : "warning"}>{p.verificationStatus}</Badge></p>
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Diverifikasi oleh</span><span className="font-mono text-xs">{p.verifiedBy ?? "—"}</span></p>
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Disetujui oleh</span><span className="font-mono text-xs">{p.approvedBy ?? "—"}</span></p>
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Catatan referensi bank</span><span>{p.bankReferenceNote ?? "—"}</span></p>
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Bukti transfer</span>
            {p.proofSignedUrl ? (
              <a href={p.proofSignedUrl} target="_blank" rel="noreferrer" className="font-semibold text-action underline">
                Buka bukti (tautan 15 menit)
              </a>
            ) : (
              <span>Belum ada bukti</span>
            )}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Aksi operator</CardTitle>
        </CardHeader>
        <CardContent>
          <OperatorPaymentActions
            paymentId={p.paymentId}
            amount={p.amount}
            verificationStatus={p.verificationStatus}
            verifiedBy={p.verifiedBy}
            approvedBy={p.approvedBy}
          />
        </CardContent>
      </Card>
    </div>
  );
}
