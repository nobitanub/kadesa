"use client";

import { useState, useTransition } from "react";
import { exportOperationalReport } from "@/modules/candidate/report-actions";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

type Section = "tasks" | "events" | "programs" | "documents";

const SECTION_LABELS: Record<Section, string> = {
  tasks: "Tugas",
  events: "Agenda",
  programs: "Program",
  documents: "Dokumen",
};

/**
 * S16 — Export laporan: pilih bagian, pratinjau (nama file + jumlah baris),
 * lalu unduh CSV + ringkasan .txt. Tanpa PDF.
 */
export function ReportExport({
  workspaceId,
  rangeDays,
  canExport,
  scope,
}: {
  workspaceId: string;
  rangeDays: number;
  canExport: boolean;
  scope: "workspace" | "own";
}) {
  const [pending, startTransition] = useTransition();
  const [sections, setSections] = useState<Section[]>(["tasks", "events", "programs", "documents"]);
  const [preview, setPreview] = useState<{ fileName: string; csv: string; summaryTxt: string; rowCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canExport) {
    return <p className="text-sm text-ink-muted">Peran Anggota tidak bisa mengekspor laporan. Auditor dan peran lain yang berhak bisa mengekspor.</p>;
  }

  const toggle = (s: Section) => {
    setSections((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const range = () => {
    const to = new Date();
    const from = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    return { from: fmt(from), to: fmt(to) };
  };

  const prepare = () => {
    if (sections.length === 0) {
      setError("Pilih minimal satu bagian untuk diekspor.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const r = await exportOperationalReport(workspaceId, {
        scope,
        range: range(),
        sections,
      });
      if (r.ok) setPreview(r.data);
      else setError(r.error.message);
    });
  };

  const download = (name: string, content: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="text-sm font-medium">Bagian yang diekspor</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(SECTION_LABELS) as Section[]).map((s) => (
            <label key={s} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-1 text-sm">
              <input type="checkbox" checked={sections.includes(s)} onChange={() => toggle(s)} className="h-4 w-4" />
              {SECTION_LABELS[s]}
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Button type="button" onClick={prepare} disabled={pending}>
        {pending ? "Menyiapkan…" : "Pratinjau export"}
      </Button>
      <Modal title="Pratinjau export" open={preview !== null} onClose={() => setPreview(null)}>
        {preview ? (
          <div className="space-y-3 text-sm">
            <p><span className="text-ink-muted">Nama file: </span><span className="font-mono text-navy">{preview.fileName}</span></p>
            <p><span className="text-ink-muted">Jumlah baris data: </span><span className="font-semibold text-navy">{preview.rowCount}</span></p>
            <p className="text-ink-muted">Format: CSV (BOM + CRLF + RFC 4180) + ringkasan .txt. Visi-misi tidak ikut export.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => download(preview.fileName, preview.csv, "text/csv;charset=utf-8")}>
                Unduh CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => download(preview.fileName.replace(/\.csv$/, ".txt"), preview.summaryTxt, "text/plain;charset=utf-8")}
              >
                Unduh ringkasan .txt
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(preview.summaryTxt);
                }}
              >
                Salin ringkasan
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
