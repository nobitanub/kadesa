"use client";

import { useState, useTransition } from "react";
import { createManualCheckout } from "@/modules/billing/actions";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/utils";

/** Versi syarat & ketentuan yang diterima saat checkout manual (MVP). */
export const TERMS_VERSION = "v1.0";

export interface PlanOption {
  id: string;
  planName: string;
  durationMonths: number;
  totalAmount: number;
}

/**
 * Checkout manual: pilih paket, baca aturan mulai/berakhir + batal/refund,
 * setujui 3 consent (TIDAK prechecked), lalu buat checkout. Harga dari DB.
 */
export function CheckoutForm({
  workspaceId,
  plans,
  preselectedPlanId,
  isOwner,
}: {
  workspaceId: string;
  plans: PlanOption[];
  preselectedPlanId: string | null;
  isOwner: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [planId, setPlanId] = useState(preselectedPlanId ?? plans[0]?.id ?? "");
  const [terms, setTerms] = useState(false);
  const [refundPolicy, setRefundPolicy] = useState(false);
  const [retention, setRetention] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    subscriptionId: string;
    invoiceNumber: string;
    amountIdr: number;
    paymentWindowEndsAt: string;
    paymentId: string;
    bankLabel: string;
  } | null>(null);

  const plan = plans.find((p) => p.id === planId);

  if (!isOwner) {
    return (
      <p className="text-sm text-ink-muted">
        Checkout hanya bisa dilakukan oleh Pemilik workspace. Hubungi pemilik workspace Anda.
      </p>
    );
  }
  if (plans.length === 0) {
    return <p className="text-sm text-ink-muted">Belum ada paket Calon yang aktif. Coba lagi nanti.</p>;
  }

  const submit = () => {
    if (!plan) return;
    if (!terms || !refundPolicy || !retention) {
      setError("Ketiga persetujuan wajib dicentang sebelum checkout.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const r = await createManualCheckout(workspaceId, {
        module_type: "candidate",
        plan_id: plan.id,
        billing_frequency: "upfront",
        accepted_terms_version: TERMS_VERSION,
        consents: { terms: true, refund_policy: true, retention_summary: true },
        idempotency_key: crypto.randomUUID(),
      });
      if (r.ok) {
        setResult({
          subscriptionId: r.data.subscriptionId,
          invoiceNumber: r.data.invoiceNumber,
          amountIdr: r.data.amountIdr,
          paymentWindowEndsAt: r.data.paymentWindowEndsAt,
          paymentId: r.data.paymentId,
          bankLabel: r.data.transferInstructions.bankLabel,
        });
      } else setError(r.error.message);
    });
  };

  if (result) {
    return (
      <div className="space-y-3 rounded-xl border border-success/40 bg-success/5 p-4">
        <p className="font-semibold text-navy">Checkout dibuat — silakan transfer</p>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-ink-muted">Rekening</dt><dd className="font-semibold text-navy">{result.bankLabel}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-ink-muted">Jumlah transfer</dt><dd className="font-semibold text-navy">{formatRupiah(result.amountIdr)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-ink-muted">Nomor invoice</dt><dd className="font-mono text-navy">{result.invoiceNumber}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-ink-muted">Batas bayar</dt><dd className="text-navy">{new Date(result.paymentWindowEndsAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</dd></div>
        </dl>
        <p className="text-sm text-ink-muted">
          Transfer tepat sesuai jumlah di atas, lalu unggah bukti transfer. Masa aktif mulai
          saat pembayaran sudah diverifikasi operator, bukan saat transfer.
        </p>
        <Button asChild>
          <a href={`/billing/checkout/${result.subscriptionId}`}>Lanjut ke unggah bukti transfer</a>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="text-sm font-medium">Pilih paket Calon</legend>
        <div className="mt-2 space-y-2">
          {plans.map((p) => (
            <label key={p.id} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
              <span className="flex items-center gap-2">
                <input type="radio" name="plan" checked={planId === p.id} onChange={() => setPlanId(p.id)} className="h-4 w-4" />
                {p.planName} · {p.durationMonths} bulan
              </span>
              <span className="font-semibold text-navy">{formatRupiah(p.totalAmount)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {plan ? (
        <div className="space-y-1 rounded-lg bg-navy-50 p-4 text-sm">
          <p><span className="text-ink-muted">Harga penuh (dibayar di muka): </span><span className="font-semibold text-navy">{formatRupiah(plan.totalAmount)}</span></p>
          <p><span className="text-ink-muted">Total komitmen: </span><span className="font-semibold text-navy">{formatRupiah(plan.totalAmount)}</span> (tanpa cicilan)</p>
          <p className="text-ink-muted">Masa aktif mulai saat pembayaran sudah diverifikasi operator dan berakhir {plan.durationMonths} bulan setelahnya.</p>
          <p className="text-ink-muted">
            Pembatalan: checkout bisa dibatalkan selama status masih menunggu pembayaran.
            Setelah aktif, refund hanya lewat pengajuan manual dan diputuskan operator.
          </p>
        </div>
      ) : null}
      <fieldset>
        <legend className="text-sm font-medium">Persetujuan (wajib)</legend>
        <div className="mt-2 space-y-2">
          <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-1 h-4 w-4" />
            Saya menyetujui Syarat &amp; Ketentuan layanan (versi {TERMS_VERSION}).
          </label>
          <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" checked={refundPolicy} onChange={(e) => setRefundPolicy(e.target.checked)} className="mt-1 h-4 w-4" />
            Saya memahami kebijakan refund: refund diajukan manual dan diputuskan operator; pembayaran yang sudah diverifikasi tidak otomatis kembali.
          </label>
          <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" checked={retention} onChange={(e) => setRetention(e.target.checked)} className="mt-1 h-4 w-4" />
            Saya memahami ringkasan arsip/retensi: data workspace tetap tersimpan dan tidak dihapus saat masa aktif berakhir atau langganan dibatalkan.
          </label>
        </div>
      </fieldset>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Button type="button" onClick={submit} disabled={pending || !plan}>
        {pending ? "Membuat checkout…" : "Buat checkout manual"}
      </Button>
    </div>
  );
}
