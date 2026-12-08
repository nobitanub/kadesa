"use client";

import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "@/lib/auth/actions";
import { clearLocalData, getLastWorkspaceId } from "@/lib/sync/queue";
import { Button } from "@/components/ui/button";

/**
 * Tombol keluar (F-05, QA Gate 2) — satu-satunya jalur logout client.
 *
 * Sebelum sesi server dihapus (`signOut`), salinan lokal workspace aktif
 * dihapus dulu lewat `clearLocalData(workspaceId)` (ADR 0010 §9) supaya
 * antrean offline tidak bertahan untuk pengguna berikutnya di perangkat
 * bersama. `workspaceId` diambil dari prop (layout server-side); bila
 * belum ada, dipakai flag workspace-terakhir.
 *
 * Penanganan gagal yang jujur: bila penghapusan lokal gagal, logout
 * TIDAK dilanjutkan diam-diam — pengguna diberi tahu dan memilih sendiri
 * "Tetap keluar" (sesi tetap harus bisa diakhiri; salinan lokal yang
 * tertinggal dicatat di pesan). Tanpa workspace id yang diketahui, tidak
 * ada salinan yang bisa dihapus — logout langsung.
 *
 * CATATAN: `signOut` sendiri (lib/auth/actions.ts) tidak menghapus
 * salinan lokal — jalur logout lain yang memanggilnya langsung akan
 * melewatkan pembersihan ini. Semua logout client wajib lewat komponen
 * ini sampai pembersihan dipindah server-side (Gate 3).
 */
export function LogoutButton({
  workspaceId,
}: {
  workspaceId?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [clearFailed, setClearFailed] = useState(false);

  const doSignOut = () => {
    startTransition(async () => {
      await signOut();
    });
  };

  const handleLogout = () => {
    setClearFailed(false);
    const wsId = workspaceId ?? getLastWorkspaceId();
    if (!wsId) {
      doSignOut();
      return;
    }
    startTransition(async () => {
      try {
        await clearLocalData(wsId);
      } catch {
        // Jangan keluar diam-diam dengan antrean tertinggal: beri tahu
        // pengguna dan biarkan ia memutuskan "Tetap keluar".
        setClearFailed(true);
        return;
      }
      await signOut();
    });
  };

  return (
    <span className="inline-flex items-center gap-2">
      {clearFailed ? (
        <span
          role="alert"
          className="hidden max-w-56 text-right text-xs leading-snug text-danger sm:inline"
        >
          Salinan lokal gagal dihapus — antrean perangkat ini mungkin masih
          tersimpan.
        </span>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={clearFailed ? doSignOut : handleLogout}
        disabled={pending}
        aria-label={clearFailed ? "Tetap keluar tanpa menghapus salinan lokal" : "Keluar"}
        title={clearFailed ? "Tetap keluar tanpa menghapus salinan lokal" : "Keluar"}
      >
        <LogOut className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">
          {pending ? "Memproses…" : clearFailed ? "Tetap keluar" : "Keluar"}
        </span>
      </Button>
    </span>
  );
}
