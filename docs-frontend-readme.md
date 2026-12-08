# Kadesa — Frontend Gate 2 (Foundation)

Scaffold Next.js lengkap di [`scaffold/`](./scaffold/) — file tree siap salin
ke repo produksi `nobitanub/kadesa` (dibuat/dikelola A10).

## Cara menyalin ke repo

```bash
# Di dalam repo nobitanub/kadesa (kosong / baru diinisialisasi A10):
cp -r ~/workspace/kades-study/gate2/frontend/scaffold/. .
# Tree ini SUDAH BERSIH: tanpa node_modules, tanpa .next, tanpa .env.local.
# (node_modules/.next sempat ada saat verifikasi build, lalu dihapus.)
git add -A && git status   # periksa: tidak ada secret, tidak ada .env.local
```

Yang disalin: `app/`, `components/`, `modules/`, `lib/`, `hooks/`,
`types/`, `scripts/`, `tests/`, `supabase/README.md`, `public/`,
`package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`,
`postcss.config.js`, `components.json`, `eslint.config.mjs`,
`vitest.config.ts`, `.env.example`, `.gitignore`, `README.md`.

## Cara menjalankan lokal

```bash
cd <repo-kadesa>
cp .env.example .env.local
# Isi .env.local dari proyek Supabase "nobi Project" yang SUDAH ADA
# (org nobinubi, ref bfwtjoznirrnkkpzunzo, region Tokyo).
# JANGAN buat proyek Supabase baru. JANGAN commit .env.local.
npm install
npm run dev        # http://localhost:3000
```

## Status verifikasi (jujur)

## Status verifikasi (jujur — dijalankan di VM, 2026-12-08 ~07.00 WIB)

Semua perintah dijalankan di `scaffold/` setelah `npm install` (Node v24.22.1,
npm 10.9.4). **Hasil: semua hijau.**

| Pemeriksaan | Hasil |
|---|---|
| `npm install` | ✅ 523 paket terpasang. Catatan: `next@15.1.6` awalnya diperingatkan npm soal CVE-2025-66478 — sudah dinaikkan ke `next@15.5.9` + `eslint-config-next@15.5.9`, peringatan hilang. |
| `npm run typecheck` (`tsc --noEmit`, strict) | ✅ Bersih, 0 error. (Sempat 9 error `implicit any` di callback cookie Supabase — diperbaiki dengan anotasi `CookieOptions` eksplisit; sempat 1 error duplikasi Vite — diperbaiki dengan menghapus dependensi `vite`/`@vitejs/plugin-react` yang bentrok dengan Vite bawaan Vitest.) |
| `npm run lint` (ESLint 9 flat + `next/core-web-vitals`) | ✅ Bersih, 0 error/warning. (Sempat 1 error `require()` di `tailwind.config.ts` — diganti ESM import; 1 warning var tak terpakai di `check-boundaries.mjs` — dihapus.) |
| `npm run check:boundaries` (ADR 0002) | ✅ `Batas modul OK (ADR 0002).` |
| `npm test` (Vitest, 2 file) | ✅ 12/12 tes lolos — validasi Zod, rumus kanonik (terlambat/progres), matriks peran, antrean offline. |
| `npm run build` (`next build`, produksi) | ✅ `Compiled successfully`, 17/17 halaman, 16 rute (lihat `scaffold/README.md`). (Sempat gagal karena `postcss.config.js` ESM tanpa `"type": "module"` — diubah ke CommonJS.) |
| Smoke test runtime (`next start`, port 3100, env **placeholder** — bukan Supabase asli) | ✅ `/api/health` → 200 `{"status":"ok",...}`; `/login` → 200; `/reset-password` → 200; `/` → 307 ke `/login`; `/dashboard` dan `/workspace/setup` → 307 ke `/login` (middleware menjaga rute aplikasi tanpa sesi). File `.env.local` placeholder sudah **dihapus** setelah tes; server dimatikan. |

**Yang BELUM terverifikasi (jujur):**
- Login/reset/undangan/workspace sungguhan terhadap proyek Supabase "nobi Project" — butuh `.env.local` asli + migrasi tabel (agen backend). Sampai migrasi ada, `createWorkspace`/`acceptInvitation`/`inviteMember` mengembalikan `NOT_IMPLEMENTED` yang jujur dan dashboard menampilkan angka 0 (kosong, bukan karangan).
- Tampilan visual di browser (screenshot 390/768/1440 px) — belum dicek; butuh probe browser / QA Gate 2.
- Alur offline nyata (matikan koneksi → draf antre → online lagi → sinkron) — fondasi (indikator + antrean + hook) ada dan teruji unit, tapi pengiriman antrean sesungguhnya adalah Gate 3.

## Yang TIDAK ada di scaffold ini (sengaja)

- Halaman MVP lengkap (Agenda/Tugas/Program/Dokumen/Tim/Laporan penuh) — Gate 3.
- PWA / service worker — Gate 4.
- Deploy Vercel — Gate 6 (jangan deploy dari scaffold ini).
- Migrasi Supabase + RLS — agen backend Gate 2 (lihat `scaffold/supabase/README.md`).
- Provider billing / webhook — pembayaran MANUAL (G1-Q1), tanpa provider di MVP.
- Mode demo, data demo, sakelar peran demo — tidak ada di produksi (G1-R16).
