import { redirect } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/app/context";
import { getMySubscriptions, getSubscriptionDetails } from "@/modules/billing/actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRupiah, formatTanggal } from "@/lib/utils";

/** Riwayat pembayaran: semua invoice + pembayaran di semua langganan workspace. */
export default async function RiwayatPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const subs = await getMySubscriptions(ctx.workspaceId);
  const details = subs.ok
    ? await Promise.all(subs.data.map((s) => getSubscriptionDetails(ctx.workspaceId, s.id)))
    : [];
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Riwayat pembayaran</h1>
        <p className="text-sm text-ink-muted">Invoice dan pembayaran semua langganan workspace.</p>
      </header>
      {!subs.ok ? (
        <p role="alert" className="text-sm text-danger">{subs.error.message}</p>
      ) : subs.data.length === 0 ? (
        <p className="text-sm text-ink-muted">Belum ada langganan atau pembayaran.</p>
      ) : (
        details.map((d, i) =>
          d.ok ? (
            <Card key={subs.data[i].id}>
              <CardHeader>
                <CardTitle>
                  <Link href={`/billing/langganan/${subs.data[i].id}`} className="underline">{d.data.subscription.planName}</Link>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div>
                  <p className="font-semibold text-navy">Invoice</p>
                  {d.data.invoices.length === 0 ? (
                    <p className="text-ink-muted">Belum ada invoice.</p>
                  ) : (
                    <ul className="space-y-1">
                      {d.data.invoices.map((inv) => (
                        <li key={inv.id} className="flex justify-between gap-3">
                          <span className="font-mono">{inv.invoiceNumber}</span>
                          <span>{formatRupiah(inv.amount)} · {inv.status}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-navy">Pembayaran</p>
                  {d.data.payments.length === 0 ? (
                    <p className="text-ink-muted">Belum ada pembayaran.</p>
                  ) : (
                    <ul className="space-y-1">
                      {d.data.payments.map((p) => (
                        <li key={p.id} className="flex justify-between gap-3">
                          <span>{formatRupiah(p.amount)} · {formatTanggal(p.createdAt)}</span>
                          <span className="font-semibold text-navy">{p.verificationStatus}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null,
        )
      )}
    </div>
  );
}
