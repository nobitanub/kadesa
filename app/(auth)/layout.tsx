import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Masuk — Kadesa",
};

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="flex min-h-screen flex-col bg-page">
      <header className="flex items-center gap-2 px-5 py-4">
        <span
          aria-hidden
          className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy text-sm font-bold text-white"
        >
          K
        </span>
        <span className="text-lg font-bold tracking-wide text-navy">KADESA</span>
        <span className="text-xs text-ink-muted">Calon Kepala Desa</span>
      </header>
      <div className="flex flex-1 items-center justify-center px-4 pb-10">
        {children}
      </div>
      <footer className="px-5 pb-5 text-center text-xs text-ink-muted">
        Aplikasi personal calon kepala desa dan tim inti.
      </footer>
    </main>
  );
}
