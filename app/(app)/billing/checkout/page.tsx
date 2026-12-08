import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { listSubscriptionPlans } from "@/modules/billing/actions";
import { CheckoutForm } from "@/components/billing/checkout-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Checkout manual — paket, aturan, consent (tidak prechecked). */
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const sp = await searchParams;
  const result = await listSubscriptionPlans();
  const plans = (result.ok ? result.data : [])
    .filter((p) => p.moduleType === "candidate")
    .map((p) => ({ id: p.id, planName: p.planName, durationMonths: p.durationMonths, totalAmount: p.totalAmount }));
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Checkout manual</h1>
        <p className="text-sm text-ink-muted">Bayar via transfer bank, lalu unggah bukti. Operator memverifikasi pembayaran Anda.</p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>Pilih paket &amp; setujui ketentuan</CardTitle>
        </CardHeader>
        <CardContent>
          {!result.ok ? (
            <p role="alert" className="text-sm text-danger">{result.error.message}</p>
          ) : (
            <CheckoutForm
              workspaceId={ctx.workspaceId}
              plans={plans}
              preselectedPlanId={sp.plan ?? null}
              isOwner={ctx.role === "owner"}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
