"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoutButton } from "@/components/auth/logout-button";

/** Sheet mobile "Lainnya" (F1): tautan di luar 5 item bottom nav. */
const ITEMS = [
  { href: "/profil", label: "Profil Calon" },
  { href: "/visi-misi", label: "Visi & Misi" },
  { href: "/dokumen", label: "Dokumen" },
  { href: "/tim", label: "Tim" },
  { href: "/laporan", label: "Laporan" },
  { href: "/notifikasi", label: "Notifikasi" },
  { href: "/billing", label: "Langganan" },
  { href: "/sinkronisasi", label: "Sinkronisasi" },
  { href: "/pengaturan", label: "Pengaturan" },
];

export function LainnyaSheet({
  open,
  onClose,
  workspaceId,
}: {
  open: boolean;
  onClose: () => void;
  workspaceId?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 md:hidden"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu lainnya"
        className="w-full rounded-t-2xl bg-surface p-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy">Lainnya</h2>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Tutup menu">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>
        <ul className="divide-y divide-line">
          {ITEMS.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onClose}
                className="flex min-h-11 items-center text-sm font-medium text-navy"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-3 border-t border-line pt-3">
          <LogoutButton workspaceId={workspaceId} />
        </div>
      </div>
    </div>
  );
}
