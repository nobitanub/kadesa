"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelManualCheckout } from "@/modules/billing/actions";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

/** Batalkan checkout yang masih menunggu pembayaran (Owner). */
export function CancelCheckoutButton({
  workspaceId,
  subscriptionId,
}: {
  workspaceId: string;
  subscriptionId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setConfirm(true)}>
        Batalkan checkout
      </Button>
      <Modal title="Batalkan checkout?" open={confirm} onClose={() => setConfirm(false)}>
        <p className="text-sm text-ink">
          Checkout dan invoice-nya dibatalkan. Anda bisa membuat checkout baru kapan saja.
          Bila sudah transfer, jangan batalkan — unggah bukti agar operator memverifikasi.
        </p>
        {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => {
              startTransition(async () => {
                const r = await cancelManualCheckout(workspaceId, { subscription_id: subscriptionId, confirm: true });
                if (r.ok) router.push("/billing");
                else setError(r.error.message);
              });
            }}
          >
            Ya, batalkan checkout
          </Button>
          <Button type="button" variant="outline" onClick={() => setConfirm(false)}>Kembali</Button>
        </div>
      </Modal>
    </>
  );
}
