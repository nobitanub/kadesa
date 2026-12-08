import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { getSubscriptionDetails, getInstallmentSchedule, listSubscriptionPlans } from "@/modules/billing/actions";
import { SubscriptionActions } from "@/components/billing/subscription-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatRupiah, formatTanggal } from "@/lib/utils";

/** Detail langganan: invoice, pembayaran, jadwal cicilan, aksi Owner. */
export default async function SubscriptionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const { id } = await params;
  const [result, installments, plansResult] = await Promise.all([
    getSubscriptionDetails(ctx.workspaceId, id),
    getInstallmentSchedule(ctx.workspaceId, id),
    listSubscriptionPlans(),
  ]);
  if (!result.ok) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-bold text-navy">Detail langganan</h1>
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      </div>
    );
  }
  const { subscription, invoices, payments } = result.data;
  const plans = (plansResult.ok ? plansResult.data : [])
    .filter((p) => p.moduleType === "candidate")
    .map((p) => ({ id: p.id, planName: p.planName, durationMonths: p.durationMonths, totalAmount: p.totalAmount }));
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">{subscription.planName}</h1>
        <p className="text-sm text-ink-muted">
          {formatRupiah(subscription.amountIdr)}
          {subscription.contractStartsAt ? ` · mulai ${formatTanggal(subscription.contractStartsAt)}` : ""}
          {subscription.contractEndsAt ? ` · berakhir ${formatTanggal(subscription.contractEndsAt)}` : ""}
        </p>
      </header>
      <Badge variant={subscription.status === "active" ? "success" : "secondary"}>{subscription.status}</Badge>
      {(subscription.status === "expired" || subscription.status === "suspended") ? (
        <p className="text-sm text-ink-muted">Masa aktif berakhir/ditangguhkan — data workspace tetap tersimpan dan tidak dihapus.</p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Invoice</CardTitle>
        </CardHeader>
        <CardContent>
          {invoices.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada invoice.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {invoices.map((inv) => (
                <li key={inv.id} className="flex justify-between gap-3">
                  <span className="font-mono">{inv.invoiceNumber}</span>
                  <span>{formatRupiah(inv.amount)} · {inv.status}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Pembayaran</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada pembayaran.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-3">
                  <span>{formatRupiah(p.amount)} · {formatTanggal(p.createdAt)}</span>
                  <span className="font-semibold text-navy">{p.verificationStatus}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Jadwal cicilan</CardTitle>
        </CardHeader>
        <CardContent>
          {!installments.ok ? (
            <p role="alert" className="text-sm text-danger">{installments.error.message}</p>
          ) : installments.data.length === 0 ? (
            <p className="text-sm text-ink-muted">Paket ini dibayar penuh di muka — tidak ada cicilan.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {installments.data.map((i) => (
                <li key={i.installmentNumber} className="flex justify-between gap-3">
                  <span>Cicilan {i.installmentNumber} · jatuh tempo {formatTanggal(i.dueAt)}</span>
                  <span>{formatRupiah(i.amount)} · {i.status}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Aksi langganan</CardTitle>
        </CardHeader>
        <CardContent>
          <SubscriptionActions
            workspaceId={ctx.workspaceId}
            subscriptionId={subscription.id}
            amountIdr={subscription.amountIdr}
            plans={plans}
            payments={payments}
            isOwner={ctx.role === "owner"}
          />
        </CardContent>
      </Card>
    </div>
  );
}
