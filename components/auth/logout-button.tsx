"use client";

import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { signOut } from "@/lib/auth/actions";
import { clearLocalData, getLastWorkspaceId, loadQueue } from "@/lib/sync/queue";
import { SyncEngine } from "@/lib/sync/engine";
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
 *
 * Hutang Gate 2 (c, 5c): bila antrean offline masih berisi item pending,
 * pengguna diperingatkan SEBELUM keluar — logout menghapus salinan lokal
 * beserta antreannya, jadi item yang belum tersinkron akan HILANG.
 * Tombol menawarkan "Sinkronkan dulu" (best-effort push via SyncEngine;
 * bila gagal, tetap bisa memilih "Tetap keluar").
 */
export function LogoutButton({
  workspaceId,
}: {
  workspaceId?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [clearFailed, setClearFailed] = useState(false);
  const [pendingOutbox, setPendingOutbox] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);

  const doSignOut = () => {
    startTransition(async () => {
      await signOut();
    });
  };

  const doClearAndSignOut = async (wsId: string) => {
    try {
      await clearLocalData(wsId);
    } catch {
      // Jangan keluar diam-diam dengan antrean tertinggal: beri tahu
      // pengguna dan biarkan ia memutuskan "Tetap keluar".
      setClearFailed(true);
      return;
    }
    await signOut();
  };

  const handleLogout = () => {
    setClearFailed(false);
    setPendingOutbox(null);
    const wsId = workspaceId ?? getLastWorkspaceId();
    if (!wsId) {
      doSignOut();
      return;
    }
    startTransition(async () => {
      const queue = await loadQueue(wsId);
      if (queue.length > 0) {
        // Peringatkan dulu: logout menghapus salinan lokal beserta antrean.
        setPendingOutbox(queue.length);
        return;
      }
      await doClearAndSignOut(wsId);
    });
  };

  const handleSyncFirst = () => {
    const wsId = workspaceId ?? getLastWorkspaceId();
    if (!wsId) return;
    setSyncing(true);
    startTransition(async () => {
      try {
        await new SyncEngine(wsId).push();
      } catch {
        // Best-effort: gagal push tetap ditampilkan sebagai antrean sisa.
      } finally {
        setSyncing(false);
        const queue = await loadQueue(wsId);
        if (queue.length === 0) {
          await doClearAndSignOut(wsId);
        } else {
          setPendingOutbox(queue.length);
        }
      }
    });
  };

  return (
    <span className="inline-flex items-center gap-2">
      {pendingOutbox !== null && pendingOutbox > 0 ? (
        <span role="alert" className="flex max-w-72 flex-col gap-1 text-right text-xs leading-snug">
          <span className="text-danger">
            {pendingOutbox} perubahan belum tersinkron — keluar akan menghapus
            antrean di perangkat ini.
          </span>
          <span className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSyncFirst}
              disabled={pending || syncing}
            >
              {syncing ? "Menyinkronkan…" : "Sinkronkan dulu"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={doSignOut}
              disabled={pending || syncing}
            >
              Tetap keluar
            </Button>
          </span>
        </span>
      ) : null}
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
        onClick={clearFailed || pendingOutbox !== null ? doSignOut : handleLogout}
        disabled={pending}
        aria-label={clearFailed || pendingOutbox !== null ? "Tetap keluar tanpa menghapus salinan lokal" : "Keluar"}
        title={clearFailed || pendingOutbox !== null ? "Tetap keluar tanpa menghapus salinan lokal" : "Keluar"}
      >
        <LogOut className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">
          {pending ? "Memproses…" : clearFailed || pendingOutbox !== null ? "Tetap keluar" : "Keluar"}
        </span>
      </Button>
    </span>
  );
}
