# Kadesa

Aplikasi personal untuk calon kepala desa dan tim inti — Modul Calon (MVP)
plus platform inti (workspace, keanggotaan, modul, billing manual).

- **Stack:** Next.js (App Router) + TypeScript (strict), Supabase
  (PostgreSQL + Auth + Storage privat), PWA, Vercel.
- **Arsitektur:** modular monolith; Server Actions + Zod; RLS defense-in-depth.
- **Pembayaran:** manual dulu (transfer + verifikasi manual, tanpa provider
  otomatis di MVP).
- **Data:** offline-first lokal + auto-sinkron ke Supabase (Supabase sumber
  kebenaran); penyimpanan lokal tidak pernah menggantikan autentikasi/peran.

## Status

- **Gate 1:** DISETUJUI (2026-12-08).
- **Gate 2 (berjalan):** foundation, auth, workspace, RLS, module registry,
  dan skema billing. Bukan deploy Vercel (Gate 6), bukan MVP lengkap (Gate 3).
- Repo ini baru berisi file dasar (README, LICENSE, `.gitignore`, CI).
  Scaffold aplikasi digabung terpisah oleh tim Gate 2.

## Menjalankan (lokal)

```bash
npm install
cp .env.example .env.local   # isi nilai dari Supabase project (jangan commit)
npm run dev                  # http://localhost:3000
```

Perintah pemeriksaan:

```bash
npm run typecheck
npm run lint
npm run test
```

## Variabel environment

Lihat `.env.example` untuk daftar nama variabel. Nilai asli hanya di
`.env.local` (tidak pernah di-commit) dan di pengaturan Vercel/Supabase.
`SUPABASE_SERVICE_ROLE_KEY` tidak pernah memakai prefix `NEXT_PUBLIC_` dan
tidak pernah sampai ke browser.

## Struktur (rencana, Gate 2)

```text
app/                 # Next.js App Router
lib/                 # env, supabase client/server, util
features/<domain>/  # batas modul ditegakkan lewat struktur + aturan impor CI
supabase/migrations/ # skema + RLS + policy dalam migrasi yang sama
```

## Lisensi

MIT — lihat `LICENSE`.
