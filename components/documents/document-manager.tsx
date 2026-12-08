"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createDocumentUploadUrl,
  completeDocumentUpload,
  updateDocumentMetadata,
  deleteDocument,
  getDocumentDownloadUrl,
} from "@/modules/candidate/document-actions";
import { DOCUMENT_CATEGORIES, DOCUMENT_MAX_BYTES, DOCUMENT_MIME_ALLOWLIST } from "@/lib/validations/document";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { formatTanggal } from "@/lib/utils";

export interface DocumentRow {
  id: string;
  title: string;
  category: string;
  visibility: string;
  mimeType: string | null;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * S15 — Dokumen: upload nyata 3 langkah (minta URL → PUT ke Storage →
 * complete + verifikasi server), unduh via signed URL 15 menit, ubah
 * metadata, hapus (file + metadata). Visibilitas default Pribadi; opsi
 * publik TIDAK dirender (G1-R08).
 */
export function DocumentManager({
  workspaceId,
  documents,
  canWrite,
}: {
  workspaceId: string;
  documents: DocumentRow[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<(typeof DOCUMENT_CATEGORIES)[number]>("Lainnya");
  const [visibility, setVisibility] = useState<"private" | "team">("private");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRow | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<{ title: string; url: string } | null>(null);

  const upload = async () => {
    if (!file) {
      setError("Pilih file dulu.");
      return;
    }
    if (title.trim().length < 3 || title.trim().length > 120) {
      setError("Judul dokumen harus 3–120 karakter.");
      return;
    }
    if (file.size > DOCUMENT_MAX_BYTES) {
      setError("Ukuran file maksimal 10 MB.");
      return;
    }
    if (!(DOCUMENT_MIME_ALLOWLIST as readonly string[]).includes(file.type)) {
      setError("Jenis file tidak diizinkan. Yang diizinkan: PDF, PNG, JPEG, WebP, Word, Excel, teks, CSV.");
      return;
    }
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      const urlResult = await createDocumentUploadUrl(workspaceId, {
        title: title.trim(),
        category,
        visibility,
        mime_type: file.type as (typeof DOCUMENT_MIME_ALLOWLIST)[number],
        size_bytes: file.size,
        file_name: file.name.slice(0, 120),
      });
      if (!urlResult.ok) {
        setError(urlResult.error.message);
        return;
      }
      // Langkah 2: PUT langsung ke Storage dengan signed upload URL.
      const put = await fetch(urlResult.data.signedUploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!put.ok) {
        setError("Unggah file ke penyimpanan gagal — coba lagi.");
        return;
      }
      // Langkah 3: complete (server memverifikasi objek + MIME + ukuran).
      const done = await completeDocumentUpload(workspaceId, {
        document_id: urlResult.data.documentId,
        storage_path: urlResult.data.storagePath,
        size_bytes: file.size,
      });
      if (done.ok) {
        setOkMsg("Dokumen diunggah.");
        setTitle("");
        setFile(null);
        router.refresh();
      } else setError(done.error.message);
    });
  };

  const download = (doc: DocumentRow) => {
    startTransition(async () => {
      const r = await getDocumentDownloadUrl(workspaceId, { document_id: doc.id });
      if (r.ok) {
        setDownloadUrl({ title: doc.title, url: r.data.signedUrl });
        window.open(r.data.signedUrl, "_blank", "noopener");
      } else setError(r.error.message);
    });
  };

  return (
    <div className="space-y-5">
      {canWrite ? (
        <Card>
          <CardContent className="space-y-4 p-5">
            <p className="font-semibold text-navy">Unggah dokumen</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="doc-title">Judul dokumen *</Label>
                <Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="doc-category">Kategori</Label>
                <select id="doc-category" value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
                  {DOCUMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="doc-visibility">Visibilitas (default Pribadi)</Label>
                <select id="doc-visibility" value={visibility} onChange={(e) => setVisibility(e.target.value as "private" | "team")} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
                  <option value="private">Pribadi — hanya pengunggah + Pemilik/Admin</option>
                  <option value="team">Tim — semua anggota aktif</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="doc-file">File (maks 10 MB)</Label>
                <Input id="doc-file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
            </div>
            {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
            {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
            <Button type="button" onClick={() => void upload()} disabled={pending || !file}>
              {pending ? "Mengunggah…" : "Unggah dokumen"}
            </Button>
          </CardContent>
        </Card>
      ) : null}
      {downloadUrl ? (
        <p role="status" className="rounded-lg bg-success/10 p-3 text-sm text-success">
          Tautan unduh “{downloadUrl.title}” dibuat (berlaku 15 menit) dan dibuka di tab baru.
        </p>
      ) : null}
      {documents.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <p className="font-semibold text-navy">Belum ada dokumen</p>
            <p className="text-sm text-ink-muted">Unggah dokumen pertama — identitas, surat, atau notulen agenda.</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {documents.map((d) => (
            <li key={d.id}>
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-semibold text-navy">{d.title}</p>
                    <p className="text-sm text-ink-muted">
                      {d.category} · {d.visibility === "private" ? "Pribadi" : "Tim"} · {formatSize(d.sizeBytes)} · {formatTanggal(d.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{d.mimeType ?? "file"}</Badge>
                    <Button type="button" size="sm" variant="outline" onClick={() => download(d)} disabled={pending}>
                      Unduh
                    </Button>
                    {canWrite ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          startTransition(async () => {
                            const r = await updateDocumentMetadata(workspaceId, {
                              document_id: d.id,
                              visibility: d.visibility === "private" ? "team" : "private",
                            });
                            if (r.ok) router.refresh();
                            else setError(r.error.message);
                          })
                        }
                        disabled={pending}
                      >
                        Ubah ke {d.visibility === "private" ? "Tim" : "Pribadi"}
                      </Button>
                    ) : null}
                    {canWrite ? (
                      <Button type="button" size="sm" variant="destructive" onClick={() => setDeleteTarget(d)}>
                        Hapus
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Modal title="Hapus dokumen?" open={deleteTarget !== null} onClose={() => setDeleteTarget(null)}>
        <p className="text-sm text-ink">
          Dokumen “{deleteTarget?.title}” akan dihapus permanen beserta file-nya di penyimpanan.
          Tindakan ini tidak bisa dibatalkan.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              if (!deleteTarget) return;
              const target = deleteTarget;
              setDeleteTarget(null);
              startTransition(async () => {
                const r = await deleteDocument(workspaceId, { document_id: target.id, confirm: true });
                if (r.ok) {
                  setOkMsg("Dokumen dihapus.");
                  router.refresh();
                } else setError(r.error.message);
              });
            }}
          >
            Ya, hapus permanen
          </Button>
          <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Batal</Button>
        </div>
      </Modal>
    </div>
  );
}
