"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { verifyManualPayment, approveManualPaymentActivation, rejectManualPayment } from "@/modules/billing/operator-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";

const REJECTION_REASONS = [
  { value: "amount_mismatch", label: "Jumlah tidak cocok" },
  { value: "proof_unreadable", label: "Bukti tidak terbaca" },
  { value: "no_matching_transfer", label: "Tidak ada transfer yang cocok" },
  { value: "duplicate_payment", label: "Pembayaran duplikat" },
  { value: "other", label: "Lainnya" },
] as const;

type RejectionReason = (typeof REJECTION_REASONS)[number]["value"];

const DUAL_CONTROL_THRESHOLD = 1_000_000;

/**
 * Aksi operator dual-control: verifikasi (billing_verify) lalu persetujuan
 * aktivasi (billing_approve) oleh orang berbeda. Ambang Rp1.000.000 mengatur
 * scope approver — server menegakkan; UI menampilkan statusnya.
 */
export function OperatorPaymentActions({
  paymentId,
  amount,
  verificationStatus,
  verifiedBy,
  approvedBy,
}: {
  paymentId: string;
  amount: number;
  verificationStatus: string;
  verifiedBy: string | null;
  approvedBy: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState<RejectionReason>("proof_unreadable");
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: { message: string } }>, okText: string) => {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        setMessage(okText);
        router.refresh();
      } else setError(r.error.message);
    });
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-muted">
        Nominal {new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(amount)}
        {amount >= DUAL_CONTROL_THRESHOLD
          ? " — di atas ambang Rp1.000.000: persetujuan harus dari approver dengan scope yang sesuai."
          : " — di bawah ambang Rp1.000.000."}
        {verifiedBy ? ` Diverifikasi oleh: ${verifiedBy}.` : ""}
        {approvedBy ? ` Disetujui oleh: ${approvedBy}.` : ""}
      </p>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-success">{message}</p> : null}
      <div className="space-y-1.5">
        <Label htmlFor="op-notes">Catatan operator (opsional, maks 500 karakter)</Label>
        <Input id="op-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
      </div>
      {verificationStatus === "pending" ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              run(
                () => verifyManualPayment({ payment_id: paymentId, decision: "verified", notes: notes.trim() || undefined }),
                "Pembayaran ditandai sudah diverifikasi — lanjut ke persetujuan aktivasi.",
              )
            }
          >
            Verifikasi pembayaran
          </Button>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="op-reason">Alasan penolakan</Label>
              <select
                id="op-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value as RejectionReason)}
                className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
              >
                {REJECTION_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run(
                  () => rejectManualPayment({ payment_id: paymentId, rejection_reason: reason, notes: notes.trim() || undefined }),
                  "Pembayaran ditolak.",
                )
              }
            >
              Tolak pembayaran
            </Button>
          </div>
        </div>
      ) : null}
      {verificationStatus === "verified" && !approvedBy ? (
        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-sm text-ink-muted">
            Pembayaran sudah diverifikasi. Persetujuan aktivasi harus dilakukan oleh operator
            lain (bukan verifikator) — dual-control.
          </p>
          <Button type="button" disabled={pending} onClick={() => setConfirmApprove(true)}>
            Setujui &amp; aktifkan langganan
          </Button>
        </div>
      ) : null}
      <Modal title="Setujui dan aktifkan langganan?" open={confirmApprove} onClose={() => setConfirmApprove(false)}>
        <p className="text-sm text-ink">
          Langganan customer diaktifkan dan masa aktif mulai berjalan. Pastikan bukti transfer
          sudah cocok dengan jumlah dan nomor invoice. Tindakan ini dicatat di audit log.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              setConfirmApprove(false);
              run(
                () => approveManualPaymentActivation({ payment_id: paymentId, confirm: true }),
                "Langganan diaktifkan.",
              );
            }}
          >
            Ya, aktifkan
          </Button>
          <Button type="button" variant="outline" onClick={() => setConfirmApprove(false)}>Batal</Button>
        </div>
      </Modal>
    </div>
  );
}
