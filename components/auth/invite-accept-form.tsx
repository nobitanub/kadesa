"use client";

import { useState, useTransition } from "react";
import { acceptInvitation, declineInvitation } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";

/**
 * S03 — terima/tolak undangan (G3-R07). Tanpa field kata sandi: kata sandi
 * diatur lewat alur Supabase invite; yang dikirim hanya invitation_id.
 * Tampilan lengkap keadaan undangan (workspace, peran, email tersamar,
 * kedaluwarsa) memakai getInvitationPublic — pekerjaan UI F6.
 */
export function InviteAcceptForm({ invitationId }: { invitationId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const accept = () => {
    setError(null);
    startTransition(async () => {
      const result = await acceptInvitation({ invitation_id: invitationId });
      if (!result.ok) setError(result.error.message);
      else setDone("Undangan diterima — Anda anggota workspace sekarang.");
    });
  };

  const decline = () => {
    setError(null);
    startTransition(async () => {
      const result = await declineInvitation({ invitation_id: invitationId });
      if (!result.ok) setError(result.error.message);
      else setDone("Undangan ditolak.");
    });
  };

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          {done}
        </p>
      )}
      <Button type="button" className="w-full" disabled={pending || !!done} onClick={accept}>
        {pending ? "Memproses…" : "Terima undangan"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        disabled={pending || !!done}
        onClick={decline}
      >
        Tolak undangan
      </Button>
    </div>
  );
}
