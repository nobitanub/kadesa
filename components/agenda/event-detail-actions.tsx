"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelEvent, changeEventStatus, recordEventOutcome } from "@/modules/candidate/event-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";

/**
 * S11 — Aksi detail agenda: catat hasil (satu-satunya jalan ke
 * "Selesai"), ubah status (Terjadwal/Dikonfirmasi saja — "Selesai" tidak
 * ditawarkan di sini), batalkan dengan alasan.
 */
export function EventDetailActions({
  workspaceId,
  eventId,
  status,
  members,
  canWrite,
}: {
  workspaceId: string;
  eventId: string;
  status: string;
  members: { userId: string; displayName: string | null }[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [outcome, setOutcome] = useState("");
  const [followUpTitle, setFollowUpTitle] = useState("");
  const [followUpAssignee, setFollowUpAssignee] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const isTerminal = status === "completed" || status === "cancelled";

  const record = () => {
    if (outcome.trim().length < 1) {
      setError("Hasil agenda wajib diisi untuk menandai selesai.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const r = await recordEventOutcome(workspaceId, {
        event_id: eventId,
        outcome_notes: outcome.trim(),
        ...(followUpTitle.trim()
          ? {
              follow_up_task: {
                title: followUpTitle.trim(),
                ...(followUpAssignee ? { assignee_user_id: followUpAssignee } : {}),
              },
            }
          : {}),
      });
      if (r.ok) {
        setOkMsg("Hasil dicatat — agenda selesai.");
        router.refresh();
      } else setError(r.error.message);
    });
  };

  return (
    <div className="space-y-4">
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
      {!isTerminal && canWrite ? (
        <>
          <div className="space-y-3 rounded-lg border border-line p-4">
            <p className="font-semibold text-navy">Catat hasil (menandai selesai)</p>
            <div className="space-y-1.5">
              <Label htmlFor="outcome">Hasil / tindak lanjut *</Label>
              <textarea
                id="outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                rows={3}
                className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="followup">Tugas tindak lanjut (opsional)</Label>
                <Input id="followup" value={followUpTitle} onChange={(e) => setFollowUpTitle(e.target.value)} placeholder="Judul tugas" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="followup-assignee">Penanggung jawab tugas</Label>
                <select id="followup-assignee" value={followUpAssignee} onChange={(e) => setFollowUpAssignee(e.target.value)} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
                  <option value="">— Belum ditentukan —</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId}</option>
                  ))}
                </select>
              </div>
            </div>
            <Button type="button" onClick={record} disabled={pending}>
              {pending ? "Menyimpan…" : "Catat hasil & tandai selesai"}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {status !== "confirmed" ? (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const r = await changeEventStatus(workspaceId, { event_id: eventId, to_status: "confirmed" });
                    if (r.ok) {
                      setOkMsg("Agenda dikonfirmasi.");
                      router.refresh();
                    } else setError(r.error.message);
                  })
                }
              >
                Konfirmasi agenda
              </Button>
            ) : null}
            <Button type="button" variant="destructive" onClick={() => setConfirmCancel(true)} disabled={pending}>
              Batalkan agenda
            </Button>
          </div>
        </>
      ) : null}
      <Modal title="Batalkan agenda?" open={confirmCancel} onClose={() => setConfirmCancel(false)}>
        <p className="text-sm text-ink">
          Agenda akan berstatus Dibatalkan (bukan dihapus). Peserta masih bisa melihat
          agenda yang dibatalkan di riwayat.
        </p>
        <div className="mt-3 space-y-1.5">
          <Label htmlFor="cancel-reason">Alasan pembatalan (opsional)</Label>
          <Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
        </div>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setConfirmCancel(false);
              startTransition(async () => {
                const r = await cancelEvent(workspaceId, {
                  event_id: eventId,
                  ...(cancelReason.trim() ? { reason: cancelReason.trim() } : {}),
                });
                if (r.ok) {
                  setOkMsg("Agenda dibatalkan.");
                  router.refresh();
                } else setError(r.error.message);
              });
            }}
          >
            Ya, batalkan
          </Button>
          <Button type="button" variant="outline" onClick={() => setConfirmCancel(false)}>Batal</Button>
        </div>
      </Modal>
    </div>
  );
}
