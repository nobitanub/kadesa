# Kadesa — Frontend Scaffold (Gate 2: Foundation)

Scaffold **siap salin ke repo** `nobitanub/kadesa`. Next.js App Router +
TypeScript strict + Tailwind + shadcn/ui + Supabase Auth (cookie-based SSR).

> **Status:** fondasi Gate 2 saja — login/workspace + shell dashboard kosong.
> Halaman MVP lengkap (Agenda/Tugas/Program/Dokumen/Tim/Laporan penuh)
> adalah Gate 3. PWA adalah Gate 4. Deploy Vercel adalah Gate 6.
> JANGAN deploy dari scaffold ini.

## Keputusan yang dikunci (Gate 1, jangan diubah sepihak)

- Token visual UX_SPEC §1: navy produksi **`#14213D`** (bukan `#0B1E3D`
  kulit Space), action blue `#2563EB`, teal `#0F766E`, bg `#F5F7FB`.
- Bahasa Indonesia, mobile-first, viewport utama 390×844.
- **Tanpa mode demo di produksi** (G1-R16): mulai kosong + panduan 3 langkah.
- Avatar **inisial** — tanpa upload foto di MVP (G1-R03).
- Pembayaran **MANUAL** (G1-Q1): transfer + verifikasi manual, tanpa provider
  otomatis di MVP. Tidak ada webhook provider di scaffold ini.
- Data lokal **tetap + auto-sinkron** ke Supabase (G1-R18, offline-first).
  Supabase = sumber kebenaran; antrean lokal hanya draf berisiko rendah.
- **Nol** Pilkada/dukungan/voting/profiling/microtargeting/Governance di MVP.
  Governance dorman (lihat `modules/governance/README.md`).
- Batas modul ADR 0002: UI hanya impor Server Action; service satu domain
  dilarang impor service domain lain — dicek `npm run check:boundaries`.

## Struktur

```text
app/
  (auth)/login            S01 — Supabase Auth (email + kata sandi)
  (auth)/reset-password   S02 — tautan reset via email
  (auth)/invite/[token]   S03 — terima undangan (token divalidasi server)
  (app)/dashboard         S04 — SHELL KOSONG: KPI dari data + panduan 3 langkah
  (app)/workspace/setup   Buat workspace (langkah 1)
  (app)/workspace/select  Pilih workspace
  (app)/agenda|tugas|program|dokumen|tim|laporan
                          Placeholder jujur "Segera hadir di Gate 3"
  (app)/pengaturan        S18 kerangka + S21 modul (Governance "Terkunci")
  api/health              GET /api/health (status minimal + build id)
components/ui/            shadcn/ui: button, input, label, card, badge, skeleton
components/shell/         Sidebar, Topbar, BottomNav (5 item, G1-R14), SyncStatus
components/auth/          Form login / reset / terima undangan / setup workspace
modules/candidate/        Tipe + label kanonik + rumus (terlambat, progres)
modules/workspace/        Server Actions: createWorkspace, listMyWorkspaces,
                          getDashboardSummary, inviteMember
modules/billing/          Bounded context terpisah — MANUAL saja (harga locked)
modules/platform/         Registry modul (Candidate aktif, Governance terkunci)
modules/governance/       DORMAN — hanya README
lib/supabase/             Client browser (anon key) + server + middleware
lib/auth/                 Sesi server-side + Server Actions auth
lib/permissions/          Matriks peran produksi (G1-R05) + kapabilitas
lib/validations/          Skema Zod (sumber kebenaran validasi)
lib/sync/                 Fondasi offline-first: tipe + antrean + hook status
hooks/                    useSyncStatus, useOnlineStatus
supabase/                 README migrasi (migrasi dikerjakan agen backend)
tests/unit/               Vitest: validasi, rumus kanonik, peran, antrean
scripts/check-boundaries.mjs  Penegakan ADR 0002 (tanpa dependensi)
```

## Menjalankan lokal

```bash
cp .env.example .env.local   # isi dari proyek Supabase "nobi Project" (SUDAH ADA)
npm install
npm run dev                  # http://localhost:3000
```

`.env.local` **tidak pernah** di-commit. Service-role key server-only,
tidak pernah diawali `NEXT_PUBLIC_`, tidak pernah ke browser (ADR 0004).

## Verifikasi

```bash
npm run typecheck          # tsc --noEmit (strict)
npm run lint               # eslint
npm run check:boundaries   # ADR 0002
npm test                   # vitest (unit)
npm run build              # next build
```

Hasil verifikasi di VM (lihat `../README.md` untuk status jujur saat ini).

## Yang masih terbuka untuk Gate 3

- Migrasi Supabase + RLS (agen backend): tabel `workspaces`/`memberships`/
  `invitations` + domain Calon. Sampai migrasi ada, aksi baca mengembalikan
  data kosong dan `createWorkspace`/`acceptInvitation`/`inviteMember`
  mengembalikan `NOT_IMPLEMENTED` yang jujur.
- Halaman penuh S05–S19, upload dokumen (Storage privat + signed URL),
  notifikasi in-app (badge = belum dibaca), audit log UI.
- Mesin sinkron penuh: kirim antrean, arah turun, resolusi konflik,
  penanda `synced_at`.
- Billing manual Gate 3: verifikasi pembayaran manual, invoice, cicilan.
