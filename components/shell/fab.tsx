"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus, X } from "lucide-react";

/**
 * FAB tambah (A2 §2.6): tambah tugas/agenda/program. Disembunyikan di
 * S05/S06 dan di desktop (sidebar sudah mencakup navigasi).
 */
export function Fab() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  if (pathname === "/profil" || pathname === "/visi-misi") return null;
  return (
    <div className="fixed bottom-20 right-4 z-40 md:hidden">
      {open ? (
        <div className="mb-2 space-y-2 rounded-xl border border-line bg-surface p-2 shadow-lg">
          <Link href="/tugas?baru=1" onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded px-3 text-sm font-medium text-navy hover:bg-navy-50">
            Tambah tugas
          </Link>
          <Link href="/agenda?baru=1" onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded px-3 text-sm font-medium text-navy hover:bg-navy-50">
            Buat agenda
          </Link>
          <Link href="/program?baru=1" onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded px-3 text-sm font-medium text-navy hover:bg-navy-50">
            Buat program
          </Link>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Tutup menu tambah" : "Tambah tugas, agenda, atau program"}
        aria-expanded={open}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-action text-white shadow-lg"
      >
        {open ? <X className="h-6 w-6" aria-hidden /> : <Plus className="h-6 w-6" aria-hidden />}
      </button>
    </div>
  );
}
