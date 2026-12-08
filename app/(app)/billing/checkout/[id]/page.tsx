import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getSubscriptionDetails } from "@/modules/billing/actions";
import { ProofUpload } from "@/components/billing/proof-upload";
import { CancelCheckoutButton } from "@/components/billing/cancel-checkout-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatRupiah, formatTanggal, formatJam } from "@/lib/utils";

const PAYMENT_LABEL: Record<string, string> = {
  pending: "Menunggu bukti",
  verified: "Sudah diverifikasi",
  rejected: "Ditolak",
};

/** Status pembayaran checkout: instruksi transfer, jendela 72 jam, unggah bukti, batalkan. */
export default async function CheckoutDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const { id } = await params;
  const result = await getSubscriptionDetails(ctx.workspaceId, id);
  if (!result.ok) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-bold text-navy">Status pembayaran</h1>
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      </div>
    );
  }
  const { subscription, invoices, payments } = result.data;
  const invoice = invoices[0];
  const payment = payments[0];
  const windowEnds = invoice?.paymentWindowEndsAt ? new Date(invoice.paymentWindowEndsAt) : null;
  const expired = windowEnds ? windowEnds.getTime() < Date.now() : false;
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Status pembayaran</h1>
        <p className="text-sm text-ink-muted">{subscription.planName} — {formatRupiah(subscription.amountIdr)}</p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>Invoice {invoice?.invoiceNumber ?? "—"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Status langganan</span><span className="font-semibold text-navy">{subscription.status}</span></p>
          <p className="flex justify-between gap-3"><span className="text-ink-muted">Status invoice</span><span className="font-semibold text-navy">{invoice?.status ?? "—"}</span></p>
          <p className="flex justify-between gap-3">
            <span className="text-ink-muted">Status pembayaran</span>
            <Badge variant={payment?.verificationStatus === "verified" ? "success" : payment?.verificationStatus === "rejected" ? "destructive" : "warning"}>
              {PAYMENT_LABEL[payment?.verificationStatus ?? "pending"] ?? payment?.verificationStatus ?? "Menunggu bukti"}
            </Badge>
          </p>
          {windowEnds ? (
            <p className="flex justify-between gap-3">
              <span className="text-ink-muted">Batas bayar (72 jam)</span>
              <span className={expired ? "font-semibold text-danger" : "font-semibold text-navy"}>
                {formatTanggal(windowEnds)} · {formatJam(windowEnds)}
                {expired ? " — jendela pembayaran sudah lewat" : ""}
              </span>
            </p>
          ) : null}
          <p className="text-ink-muted">
            Nomor rekening transfer ditampilkan saat checkout dibuat. Bila Anda menutup halaman
            checkout, buat checkout baru dari halaman Paket — pembayaran lama yang sudah lewat
            jendela tidak diproses.
          </p>
        </CardContent>
      </Card>
      {subscription.status === "pending_payment" && payment ? (
        <Card>
          <CardHeader>
            <CardTitle>Unggah bukti transfer</CardTitle>
          </CardHeader>
          <CardContent>
            <ProofUpload workspaceId={ctx.workspaceId} paymentId={payment.id} />
          </CardContent>
        </Card>
      ) : null}
      {subscription.status === "pending_payment" && ctx.role === "owner" ? (
        <CancelCheckoutButton workspaceId={ctx.workspaceId} subscriptionId={subscription.id} />
      ) : null}
      {subscription.status === "active" ? (
        <p className="text-sm text-success">Pembayaran sudah diverifikasi — langganan aktif sampai {subscription.contractEndsAt ? formatTanggal(subscription.contractEndsAt) : "—"}.</p>
      ) : null}
    </div>
  );
}
