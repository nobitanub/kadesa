"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  upsertVisionMissionItem,
  publishVisionMissionItem,
  reorderVisionMissionItems,
  deleteVisionMissionItem,
} from "@/modules/candidate/profile-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";

export interface VisionMissionItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  sortOrder: number;
  status: string;
  publishedAt: string | null;
}

/**
 * S06 — Editor visi-misi. Visi 20–280 karakter (simpan draf boleh kosong
 * dengan peringatan; terbitkan kosong ditolak). Misi judul 3–80, isi
 * 10–500. Naik/Turun tanpa drag (tidak tampil di ujung). Hapus misi =
 * konfirmasi dampak + toast Urungkan 8 detik; hapus tidak tampil bila
 * tinggal 1 misi. Edit butir published → butir itu kembali draf +
 * lencana "Ada perubahan belum diterbitkan".
 */
export function VisionMissionEditor({
  workspaceId,
  items,
  canEdit,
  canPublish,
  relatedDocCount,
}: {
  workspaceId: string;
  items: VisionMissionItem[];
  canEdit: boolean;
  canPublish: boolean;
  relatedDocCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const vision = items.find((i) => i.kind === "vision");
  const missions = items.filter((i) => i.kind === "mission").sort((a, b) => a.sortOrder - b.sortOrder);
  const [visionBody, setVisionBody] = useState(vision?.body ?? "");
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VisionMissionItem | null>(null);
  const [undo, setUndo] = useState<{ title: string; body: string } | null>(null);

  const publishedCount = items.filter((i) => i.status === "published").length;
  const hasUnpublishedChanges = items.some((i) => i.status === "draft") && publishedCount > 0;

  const run = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, okText?: string) => {
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        if (okText) setOkMsg(okText);
        router.refresh();
      } else setError(r.error?.message ?? "Terjadi kesalahan.");
    });
  };

  const saveVision = () => {
    if (visionBody.trim().length > 0 && (visionBody.trim().length < 20 || visionBody.trim().length > 280)) {
      setError("Visi harus 20–280 karakter.");
      return;
    }
    run(
      () =>
        upsertVisionMissionItem(workspaceId, {
          ...(vision ? { id: vision.id } : {}),
          kind: "vision",
          title: "Visi",
          body: visionBody.trim(),
        }),
      "Visi disimpan sebagai draf.",
    );
  };

  const publishVision = () => {
    if (!vision || vision.body.trim().length < 20) {
      setError("Visi kosong atau kurang dari 20 karakter — tidak bisa diterbitkan. Isi dulu, lalu terbitkan.");
      return;
    }
    run(() => publishVisionMissionItem(workspaceId, { item_id: vision.id, scope: "item" }), "Visi diterbitkan.");
  };

  const addMission = () => {
    if (newTitle.trim().length < 3 || newTitle.trim().length > 80) {
      setError("Judul misi harus 3–80 karakter.");
      return;
    }
    if (newBody.trim().length < 10 || newBody.trim().length > 500) {
      setError("Isi misi harus 10–500 karakter.");
      return;
    }
    run(
      () =>
        upsertVisionMissionItem(workspaceId, {
          kind: "mission",
          title: newTitle.trim(),
          body: newBody.trim(),
        }),
      "Misi ditambahkan sebagai draf.",
    );
    setNewTitle("");
    setNewBody("");
  };

  const saveEdit = (item: VisionMissionItem) => {
    if (editTitle.trim().length < 3 || editTitle.trim().length > 80) {
      setError("Judul misi harus 3–80 karakter.");
      return;
    }
    if (editBody.trim().length < 10 || editBody.trim().length > 500) {
      setError("Isi misi harus 10–500 karakter.");
      return;
    }
    run(
      () =>
        upsertVisionMissionItem(workspaceId, {
          id: item.id,
          kind: "mission",
          title: editTitle.trim(),
          body: editBody.trim(),
        }),
      "Misi disimpan (kembali ke draf bila sebelumnya diterbitkan).",
    );
    setEditId(null);
  };

  const doDelete = (item: VisionMissionItem) => {
    const snapshot = { title: item.title, body: item.body };
    setDeleteTarget(null);
    run(
      () => deleteVisionMissionItem(workspaceId, { item_id: item.id, confirm: true }),
      "Misi dihapus.",
    );
    setUndo(snapshot);
    window.setTimeout(() => setUndo(null), 8000);
  };

  const undoDelete = () => {
    if (!undo) return;
    setUndo(null);
    run(
      () => upsertVisionMissionItem(workspaceId, { kind: "mission", title: undo.title, body: undo.body }),
      "Penghapusan misi dibatalkan.",
    );
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">
        {missions.length} misi · {publishedCount} diterbitkan
        {hasUnpublishedChanges ? (
          <span className="ml-2 rounded bg-warning/10 px-2 py-1 text-xs font-bold text-warning">
            Ada perubahan belum diterbitkan
          </span>
        ) : null}
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Visi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="visi">Pernyataan visi (20–280 karakter)</Label>
            <textarea
              id="visi"
              value={visionBody}
              onChange={(e) => setVisionBody(e.target.value)}
              disabled={!canEdit}
              rows={4}
              className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="text-xs text-ink-muted">
              {visionBody.trim().length}/280 karakter.
              {visionBody.trim().length === 0 ? " Menyimpan draf kosong diizinkan, tetapi akan ada peringatan." : ""}
              {vision ? ` Status: ${vision.status === "published" ? "Diterbitkan" : "Draf"}.` : ""}
            </p>
          </div>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
          <div className="flex flex-wrap gap-2">
            {canEdit ? (
              <Button type="button" onClick={saveVision} disabled={pending}>
                Simpan visi (draf)
              </Button>
            ) : null}
            {canPublish && vision ? (
              <Button type="button" variant="outline" onClick={publishVision} disabled={pending}>
                Terbitkan visi
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Misi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {missions.length === 0 ? (
            <p className="text-sm text-ink-muted">
              Belum ada misi. Contoh judul untuk diisi: “Perbaiki jalan desa”, “Posyandu keliling”, “Pelatihan UMKM”.
            </p>
          ) : (
            <ol className="space-y-3">
              {missions.map((m, idx) => (
                <li key={m.id} className="rounded-lg border border-line p-4">
                  {editId === m.id ? (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-title-${m.id}`}>Judul misi</Label>
                        <Input id={`edit-title-${m.id}`} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-body-${m.id}`}>Isi misi</Label>
                        <textarea
                          id={`edit-body-${m.id}`}
                          value={editBody}
                          onChange={(e) => setEditBody(e.target.value)}
                          rows={3}
                          className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" size="sm" onClick={() => saveEdit(m)} disabled={pending}>Simpan</Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditId(null)}>Batal</Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-semibold text-navy">
                          {idx + 1}. {m.title}
                        </p>
                        <Badge variant={m.status === "published" ? "success" : "secondary"}>
                          {m.status === "published" ? "Diterbitkan" : "Draf"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-ink">{m.body}</p>
                      {canEdit ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => { setEditId(m.id); setEditTitle(m.title); setEditBody(m.body); }}>
                            Ubah
                          </Button>
                          {idx > 0 ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => run(() => reorderVisionMissionItems(workspaceId, { item_id: m.id, direction: "up" }))} disabled={pending}>
                              Naik
                            </Button>
                          ) : null}
                          {idx < missions.length - 1 ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => run(() => reorderVisionMissionItems(workspaceId, { item_id: m.id, direction: "down" }))} disabled={pending}>
                              Turun
                            </Button>
                          ) : null}
                          {missions.length > 1 ? (
                            <Button type="button" size="sm" variant="destructive" onClick={() => setDeleteTarget(m)}>
                              Hapus
                            </Button>
                          ) : null}
                          {canPublish && m.status !== "published" ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => run(() => publishVisionMissionItem(workspaceId, { item_id: m.id, scope: "item" }), "Misi diterbitkan.")} disabled={pending}>
                              Terbitkan
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
          {canEdit ? (
            <div className="space-y-3 rounded-lg border border-dashed border-line p-4">
              <p className="font-semibold text-navy">Tambah misi</p>
              <div className="space-y-1.5">
                <Label htmlFor="new-mission-title">Judul misi (3–80 karakter)</Label>
                <Input id="new-mission-title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-mission-body">Isi misi (10–500 karakter)</Label>
                <textarea
                  id="new-mission-body"
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  rows={3}
                  className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <Button type="button" onClick={addMission} disabled={pending}>
                Tambah misi
              </Button>
            </div>
          ) : null}
          {canPublish && missions.some((m) => m.status === "draft") ? (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                run(
                  () => publishVisionMissionItem(workspaceId, { item_id: missions[0].id, scope: "section" }),
                  "Semua misi draf diterbitkan.",
                )
              }
              disabled={pending}
            >
              Terbitkan semua misi
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex items-center justify-between gap-3 p-5">
          <div>
            <p className="font-semibold text-navy">Dokumen terkait</p>
            <p className="text-sm text-ink-muted">
              {relatedDocCount > 0
                ? `${relatedDocCount} dokumen kategori Visi-misi.`
                : "Belum ada dokumen kategori Visi-misi."}
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/dokumen?kategori=Visi-misi">Lihat dokumen →</Link>
          </Button>
        </CardContent>
      </Card>

      {undo ? (
        <div role="status" className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-navy px-4 py-3 text-sm text-white shadow-lg md:bottom-8">
          <span>Misi dihapus.</span>
          <button type="button" onClick={undoDelete} className="min-h-11 font-semibold text-white underline underline-offset-4">
            Urungkan
          </button>
        </div>
      ) : null}

      <Modal title="Hapus misi?" open={deleteTarget !== null} onClose={() => setDeleteTarget(null)}>
        <p className="text-sm text-ink">
          Misi “{deleteTarget?.title}” akan dihapus permanen dari daftar visi-misi. Misi yang
          sudah diterbitkan ikut hilang dari tampilan yang diterbitkan.
        </p>
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="destructive" onClick={() => deleteTarget && doDelete(deleteTarget)}>
            Ya, hapus misi
          </Button>
          <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
            Batal
          </Button>
        </div>
      </Modal>
    </div>
  );
}
