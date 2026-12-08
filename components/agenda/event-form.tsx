"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createEvent, updateEvent } from "@/modules/candidate/event-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Konversi ISO ke nilai datetime-local (zona Asia/Jakarta). */
export function toDatetimeLocal(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** S09 — Form agenda (buat + ubah). Bentrok jadwal ditampilkan sebagai peringatan, bukan blokir. */
export function EventForm({
  workspaceId,
  event,
  members,
  programs,
  canWrite,
}: {
  workspaceId: string;
  event?: {
    id: string;
    title: string;
    description: string;
    location_text: string | null;
    starts_at: string;
    ends_at: string;
    owner_user_id: string | null;
    program_id: string | null;
    participants: string[];
  };
  members: { userId: string; displayName: string | null }[];
  programs: { id: string; title: string }[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [location, setLocation] = useState(event?.location_text ?? "");
  const [startsAt, setStartsAt] = useState(event ? toDatetimeLocal(event.starts_at) : "");
  const [endsAt, setEndsAt] = useState(event ? toDatetimeLocal(event.ends_at) : "");
  const [ownerId, setOwnerId] = useState(event?.owner_user_id ?? "");
  const [programId, setProgramId] = useState(event?.program_id ?? "");
  const [participantIds, setParticipantIds] = useState<string[]>(event?.participants ?? []);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const save = () => {
    if (title.trim().length < 3 || title.trim().length > 120) {
      setError("Judul agenda harus 3–120 karakter.");
      return;
    }
    if (!startsAt || !endsAt) {
      setError("Waktu mulai dan selesai wajib diisi.");
      return;
    }
    const startIso = new Date(startsAt).toISOString();
    const endIso = new Date(endsAt).toISOString();
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      setError("Waktu selesai harus setelah waktu mulai.");
      return;
    }
    setError(null);
    setWarning(null);
    setOkMsg(null);
    startTransition(async () => {
      const r = event
        ? await updateEvent(workspaceId, {
            event_id: event.id,
            title: title.trim(),
            description: description.trim() || null,
            location_text: location.trim() || null,
            starts_at: startIso,
            ends_at: endIso,
            owner_user_id: ownerId || null,
            program_id: programId || null,
            participants: participantIds,
          })
        : await createEvent(workspaceId, {
            title: title.trim(),
            description: description.trim() || undefined,
            location_text: location.trim() || null,
            starts_at: startIso,
            ends_at: endIso,
            owner_user_id: ownerId || null,
            program_id: programId || null,
            participants: participantIds,
          });
      if (r.ok) {
        if ("warning" in r.data && r.data.warning === "schedule_conflict") {
          setWarning("Peringatan: agenda ini bentrok dengan agenda lain pada waktu yang sama. Agenda tetap dibuat — periksa dan sesuaikan bila perlu.");
        }
        setOkMsg(event ? "Agenda diubah." : "Agenda dibuat.");
        router.refresh();
        if (!event) router.push("/agenda");
      } else setError(r.error.message);
    });
  };

  const toggleParticipant = (id: string) => {
    setParticipantIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="event-title">Judul agenda *</Label>
        <Input id="event-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canWrite} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="event-desc">Catatan</Label>
        <textarea
          id="event-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={!canWrite}
          rows={3}
          className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="event-start">Waktu mulai *</Label>
          <Input id="event-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} disabled={!canWrite} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-end">Waktu selesai *</Label>
          <Input id="event-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} disabled={!canWrite} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-location">Lokasi</Label>
          <Input id="event-location" value={location} onChange={(e) => setLocation(e.target.value)} disabled={!canWrite} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-owner">PIC</Label>
          <select id="event-owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} disabled={!canWrite} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            <option value="">— Belum ditentukan —</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-program">Program terkait</Label>
          <select id="event-program" value={programId} onChange={(e) => setProgramId(e.target.value)} disabled={!canWrite} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
            <option value="">— Tanpa program —</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Peserta internal</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {members.map((m) => (
            <label key={m.userId} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-1 text-sm">
              <input
                type="checkbox"
                checked={participantIds.includes(m.userId)}
                onChange={() => toggleParticipant(m.userId)}
                disabled={!canWrite}
                className="h-4 w-4"
              />
              {m.displayName ?? m.userId}
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {warning ? <p role="alert" className="rounded-lg bg-warning/10 p-3 text-sm text-warning">{warning}</p> : null}
      {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
      {canWrite ? (
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? "Menyimpan…" : event ? "Simpan perubahan" : "Buat agenda"}
        </Button>
      ) : null}
    </div>
  );
}
