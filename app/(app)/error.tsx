"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * Error boundary area aplikasi (UX_SPEC §6: error persisten tetap terlihat,
 * tanpa detail internal).
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Hanya log ke console server-side via digest; tanpa stack trace ke user.
    console.error("App error:", error.digest ?? error.message);
  }, [error]);

  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-6"
    >
      <h2 className="text-lg font-bold text-navy">Terjadi kesalahan</h2>
      <p className="text-sm text-ink-muted">
        Maaf, halaman ini tidak bisa dimuat. Coba muat ulang — bila berlanjut,
        hubungi pemilik workspace Anda.
      </p>
      <Button onClick={reset}>Muat ulang halaman</Button>
    </div>
  );
}
