"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  requestManualRenewal,
  requestManualRefund,
  enableAutoRenew,
  disableAutoRenew,
  requestDataExport,
} from "@/modules/billing/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRupiah } from "@/lib/utils";
import { TERMS_VERSION, type PlanOption } from "./checkout-form";

/**
 * Aksi langganan (Owner): perpanjang manual, minta refund, auto-renew,
 * minta export data. Semua butuh konfirmasi eksplisit di server.
 */
export function SubscriptionActions({
  workspaceId,
  subscriptionId,
  amountIdr,
  plans,
  payments,
  isOwner,
}: {
  workspaceId: string;
  subscriptionId: string;
  amountIdr: number;
  plans: PlanOption[];
  payments: { id: string; amount: number; verificationStatus: string; createdAt: string }[];
  isOwner: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [consents, setConsents] = useState({ terms: false, refund: false, retention: false });
  const [refundPaymentId, setRefundPaymentId] = useState(payments.find((p) => p.verificationStatus === "verified")?.id ?? "");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOwner) {
    return <p className="text-sm text-ink-muted">Aksi langganan hanya untuk Pemilik workspace.</p>;
  }

  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, okText: string) => {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        setMessage(okText);
        router.refresh();
      } else setError(r.error?.message ?? "Terjadi kesalahan.");
    });
  };

  const renew = () => {
    if (!planId) return;
    if (!consents.terms || !consents.refund || !consents.retention) {
      setError("Ketiga persetujuan wajib dicentang untuk perpanjangan.");
      return;
    }
    run(
      () =>
        requestManualRenewal(workspaceId, {
          subscription_id: subscriptionId,
          plan_id: planId,
          accepted_terms_version: TERMS_VERSION,
          consents: { terms: true, refund_policy: true, retention_summary: true },
          idempotency_key: crypto.randomUUID(),
        }),
      "Perpanjangan manual diajukan — lanjutkan pembayaran seperti checkout baru.",
    );
  };

  const refund = () => {
    const amount = Number(refundAmount);
    if (!refundPaymentId || !Number.isInteger(amount) || amount <= 0) {
      setError("Pilih pembayaran dan isi jumlah refund yang valid.");
      return;
    }
    if (refundReason.trim().length < 1) {
      setError("Alasan refund wajib diisi.");
      return;
    }
    run(
      () =>
        requestManualRefund(workspaceId, {
          payment_id: refundPaymentId,
          amount,
          reason: refundReason.trim(),
        }),
      "Permintaan refund diajukan — operator akan memprosesnya.",
    );
  };

  return (
    <div className="space-y-5">
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-success">{message}</p> : null}

      <div className="space-y-3">
        <p className="font-semibold text-navy">Perpanjang manual</p>
        <div className="flex flex-wrap gap-2">
          <select
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            aria-label="Paket perpanjangan"
            className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>{p.planName} · {p.durationMonths} bln · {formatRupiah(p.totalAmount)}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2 text-sm">
          {[
            ["terms", "Saya menyetujui Syarat & Ketentuan (versi " + TERMS_VERSION + ")."],
            ["refund", "Saya memahami kebijakan refund manual."],
            ["retention", "Saya memahami ringkasan arsip/retensi data."],
          ].map(([key, label]) => (
            <label key={key} className="flex min-h-11 cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                checked={consents[key as keyof typeof consents]}
                onChange={(e) => setConsents((prev) => ({ ...prev, [key]: e.target.checked }))}
                className="mt-1 h-4 w-4"
              />
              {label}
            </label>
          ))}
        </div>
        <Button type="button" onClick={renew} disabled={pending || !planId}>Ajukan perpanjangan</Button>
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <p className="font-semibold text-navy">Minta refund</p>
        {payments.length === 0 ? (
          <p className="text-sm text-ink-muted">Belum ada pembayaran pada langganan ini.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="refund-payment">Pembayaran</Label>
                <select
                  id="refund-payment"
                  value={refundPaymentId}
                  onChange={(e) => setRefundPaymentId(e.target.value)}
                  className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
                >
                  {payments.map((p) => (
                    <option key={p.id} value={p.id}>{formatRupiah(p.amount)} · {p.verificationStatus}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-amount">Jumlah (Rp)</Label>
                <Input id="refund-amount" inputMode="numeric" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} placeholder="mis. 899000" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-reason">Alasan</Label>
                <Input id="refund-reason" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} maxLength={500} />
              </div>
            </div>
            <Button type="button" variant="outline" onClick={refund} disabled={pending}>Ajukan refund</Button>
          </>
        )}
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <p className="font-semibold text-navy">Perpanjangan otomatis (manual)</p>
        <p className="text-sm text-ink-muted">
          Auto-renew hanya menandai langganan untuk diperpanjang — pembayaran tetap manual
          via transfer dan diverifikasi operator. Tidak ada penagihan otomatis.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              run(
                () => enableAutoRenew(workspaceId, { subscription_id: subscriptionId, terms_version: TERMS_VERSION, renewal_amount: amountIdr }),
                "Perpanjangan otomatis diaktifkan.",
              )
            }
          >
            Aktifkan auto-renew
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => disableAutoRenew(workspaceId, { subscription_id: subscriptionId }), "Perpanjangan otomatis dimatikan.")}
          >
            Matikan auto-renew
          </Button>
        </div>
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <p className="font-semibold text-navy">Export data workspace</p>
        <p className="text-sm text-ink-muted">
          Minta salinan data workspace (CSV). Permintaan dicatat; operator menyiapkan file-nya.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => requestDataExport(workspaceId, { scope: "workspace", format: "csv" }), "Permintaan export data diajukan.")}
        >
          Minta export data (CSV)
        </Button>
      </div>
    </div>
  );
}
