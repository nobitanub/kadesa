"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createProgram, updateProgram, changeProgramStatus, archiveProgram } from "@/modules/candidate/program-actions";
import { PROGRAM_CATEGORIES, PROGRAM_STATUS_LABELS, type ProgramStatus } from "@/modules/candidate/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";

/**
 * S07/S08 — Form program (buat + ubah) + ubah status + arsip.
 * Arsip = status terminal, bukan hapus (G1-R12). Filter kategori memakai
 * 8 kategori kanonik (dropdown, bukan teks bebas).
 */
export function ProgramForm({
  workspaceId,
  program,
  members,
  canWrite,
}: {
  workspaceId: string;
  program?: {
    id: string;
    title: string;
    description: string;
    category: string;
    status: string;
    ownerUserId: string | null;
    startDate: string | null;
    endDate: string | null;
  };
  members: { userId: string; displayName: string | null }[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(program?.title ?? "");
  const [description, setDescription] = useState(program?.description ?? "");
  const [category, setCategory] = useState(program?.category ?? PROGRAM_CATEGORIES[0]);
  const [ownerId, setOwnerId] = useState(program?.ownerUserId ?? "");
  const [startDate, setStartDate] = useState(program?.startDate ?? "");
  const [endDate, setEndDate] = useState(program?.endDate ?? "");
  const [status, setStatus] = useState(program?.status ?? "idea");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const save = () => {
    if (title.trim().length < 3 || title.trim().length > 120) {
      setError("Judul program harus 3–120 karakter.");
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setError("Tanggal selesai harus setelah tanggal mulai.");
      return;
    }
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      const input = {
        title: title.trim(),
        description: description.trim() || undefined,
        category: category as (typeof PROGRAM_CATEGORIES)[number],
        owner_user_id: ownerId || null,
        start_date: startDate || null,
        end_date: endDate || null,
      };
      const r = program
        ? await updateProgram(workspaceId, { program_id: program.id, ...input })
        : await createProgram(workspaceId, input);
      if (r.ok) {
        setOkMsg(program ? "Program diubah." : "Program dibuat.");
        router.refresh();
        if (!program) router.push("/program");
      } else setError(r.error.message);
    });
  };

  const changeStatus = (to: ProgramStatus) => {
    if (!program) return;
    startTransition(async () => {
      const r = await changeProgramStatus(workspaceId, { program_id: program.id, to_status: to });
      if (r.ok) {
        setStatus(to);
        setOkMsg(`Status program menjadi “${PROGRAM_STATUS_LABELS[to]}”.`);
        router.refresh();
      } else setError(r.error.message);
    });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="program-title">Judul program *</Label>
        <Input id="program-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canWrite} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="program-desc">Deskripsi</Label>
        <textarea
          id="program-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={!canWrite}
          rows={4}
          className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="program-category">Kategori</Label>
          <select
            id="program-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={!canWrite}
            className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
          >
            {PROGRAM_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="program-owner">Penanggung jawab</Label>
          <select
            id="program-owner"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            disabled={!canWrite}
            className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
          >
            <option value="">— Belum ditentukan —</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="program-start">Tanggal mulai</Label>
          <Input id="program-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} disabled={!canWrite} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="program-end">Tanggal selesai</Label>
          <Input id="program-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} disabled={!canWrite} />
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? "Menyimpan…" : program ? "Simpan perubahan" : "Buat program"}
          </Button>
          {program && program.status !== "archived" ? (
            <Button type="button" variant="outline" onClick={() => setConfirmArchive(true)} disabled={pending}>
              Arsipkan
            </Button>
          ) : null}
        </div>
      ) : null}
      {program && canWrite ? (
        <div className="space-y-1.5">
          <Label htmlFor="program-status">Ubah status</Label>
          <select
            id="program-status"
            value={status}
            onChange={(e) => changeStatus(e.target.value as ProgramStatus)}
            disabled={pending}
            className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm sm:w-64"
          >
            {(Object.keys(PROGRAM_STATUS_LABELS) as ProgramStatus[]).map((s) => (
              <option key={s} value={s}>{PROGRAM_STATUS_LABELS[s]}</option>
            ))}
          </select>
          <p className="text-xs text-ink-muted">Program yang sudah selesai tidak bisa dibuka lagi; buat program baru bila perlu dilanjutkan.</p>
        </div>
      ) : null}
      <Modal title="Arsipkan program?" open={confirmArchive} onClose={() => setConfirmArchive(false)}>
        <p className="text-sm text-ink">
          Program “{program?.title}” akan diarsipkan dan tidak muncul di daftar default
          (“Semua kecuali Diarsipkan”). Data program dan tugas terkait tetap tersimpan dan
          bisa dilihat lewat filter “Diarsipkan”. Ini bukan hapus permanen.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              if (!program) return;
              setConfirmArchive(false);
              startTransition(async () => {
                const r = await archiveProgram(workspaceId, { program_id: program.id, confirm: true });
                if (r.ok) {
                  setOkMsg("Program diarsipkan.");
                  router.refresh();
                } else setError(r.error.message);
              });
            }}
          >
            Ya, arsipkan
          </Button>
          <Button type="button" variant="outline" onClick={() => setConfirmArchive(false)}>Batal</Button>
        </div>
      </Modal>
    </div>
  );
}
