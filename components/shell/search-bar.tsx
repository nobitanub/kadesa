"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { searchWorkspace } from "@/modules/candidate/report-actions";
import { Input } from "@/components/ui/input";

/**
 * Pencarian topbar tengah (A2 §2.4): hasil dikelompokkan Tugas + Agenda +
 * Dokumen (maks 5 per kelompok). Tanpa profil/visi-misi (R-12-14).
 */
export function SearchBar({ workspaceId }: { workspaceId?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [results, setResults] = useState<{
    tasks: { id: string; title: string }[];
    events: { id: string; title: string }[];
    documents: { id: string; title: string }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = (value: string) => {
    setQ(value);
    if (!workspaceId || value.trim().length < 2) {
      setResults(null);
      setOpen(false);
      return;
    }
    setOpen(true);
    startTransition(async () => {
      const r = await searchWorkspace(workspaceId, { q: value.trim() });
      if (r.ok) {
        setResults(r.data);
        setError(null);
      } else {
        setResults(null);
        setError(r.error.message);
      }
    });
  };

  const empty =
    results && results.tasks.length === 0 && results.events.length === 0 && results.documents.length === 0;

  return (
    <div className="relative hidden w-full max-w-md md:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      <Input
        type="search"
        value={q}
        onChange={(e) => run(e.target.value)}
        onFocus={() => q.trim().length >= 2 && setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 200)}
        placeholder="Cari informasi..."
        aria-label="Cari tugas, agenda, dan dokumen"
        className="pl-9"
      />
      {open ? (
        <div className="absolute inset-x-0 top-full z-50 mt-2 rounded-xl border border-line bg-surface p-3 shadow-lg">
          {pending ? (
            <p className="text-sm text-ink-muted">Mencari…</p>
          ) : error ? (
            <p role="alert" className="text-sm text-danger">{error}</p>
          ) : empty ? (
            <p className="text-sm text-ink-muted">Tidak ada hasil untuk “{q}”.</p>
          ) : results ? (
            <div className="space-y-3">
              {results.tasks.length > 0 ? (
                <section aria-label="Tugas">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Tugas</p>
                  <ul>
                    {results.tasks.map((t) => (
                      <li key={t.id}>
                        <Link href={`/tugas/${t.id}`} className="block min-h-11 rounded px-1 py-2 text-sm text-navy hover:bg-navy-50">
                          {t.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {results.events.length > 0 ? (
                <section aria-label="Agenda">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Agenda</p>
                  <ul>
                    {results.events.map((e) => (
                      <li key={e.id}>
                        <Link href={`/agenda/${e.id}`} className="block min-h-11 rounded px-1 py-2 text-sm text-navy hover:bg-navy-50">
                          {e.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {results.documents.length > 0 ? (
                <section aria-label="Dokumen">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Dokumen</p>
                  <ul>
                    {results.documents.map((d) => (
                      <li key={d.id}>
                        <Link href="/dokumen" className="block min-h-11 rounded px-1 py-2 text-sm text-navy hover:bg-navy-50">
                          {d.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
