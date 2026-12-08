"use client";

import { useRef, useState, useTransition } from "react";
import { createPaymentProofUploadUrl, completePaymentProofUpload } from "@/modules/billing/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

const PROOF_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
const PROOF_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Unggah bukti transfer (maks 5 MB): 3 langkah — minta URL upload →
 * PUT file ke signed URL → konfirmasi ke server. Tanpa bukti, pembayaran
 * tetap menunggu dan bisa kedaluwarsa setelah 72 jam.
 */
export function ProofUpload({
  workspaceId,
  paymentId,
}: {
  workspaceId: string;
  paymentId: string;
}) {
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = () => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Pilih file bukti transfer dulu.");
      return;
    }
    if (!(PROOF_MIME as readonly string[]).includes(file.type)) {
      setError("Format bukti harus JPG, PNG, WebP, atau PDF.");
      return;
    }
    if (file.size > PROOF_MAX_BYTES) {
      setError("Ukuran bukti maksimal 5 MB.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const urlResult = await createPaymentProofUploadUrl(workspaceId, {
        payment_id: paymentId,
        mime_type: file.type as (typeof PROOF_MIME)[number],
        size_bytes: file.size,
        file_name: file.name,
      });
      if (!urlResult.ok) {
        setError(urlResult.error.message);
        return;
      }
      const put = await fetch(urlResult.data.signedUploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!put.ok) {
        setError("Gagal mengunggah file bukti. Coba lagi.");
        return;
      }
      const doneResult = await completePaymentProofUpload(workspaceId, {
        payment_id: paymentId,
        storage_path: urlResult.data.storagePath,
        size_bytes: file.size,
        bank_reference_note: note.trim() || undefined,
      });
      if (doneResult.ok) setDone(true);
      else setError(doneResult.error.message);
    });
  };

  if (done) {
    return (
      <p role="status" className="text-sm text-success">
        Bukti transfer terkirim. Operator akan memverifikasi pembayaran Anda.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="proof-file">Bukti transfer (JPG/PNG/WebP/PDF, maks 5 MB)</Label>
        <input ref={fileRef} id="proof-file" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" className="block w-full text-sm" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="proof-note">Catatan referensi bank (opsional)</Label>
        <Input id="proof-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. nomor referensi transfer" maxLength={200} />
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Button type="button" onClick={upload} disabled={pending}>
        {pending ? "Mengunggah…" : "Unggah bukti transfer"}
      </Button>
    </div>
  );
}
