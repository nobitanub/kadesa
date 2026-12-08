# Arsitektur Fondasi Gate 2 — Kadesa

- Proyek: Kadesa v2.1 — Modul Calon (MVP) + Core Platform
- Tanggal: 2026-12-08
- Penulis: A3 — Solution Architect (Gate 2)
- Status: Diajukan ke Orchestrator A0
- Sumber kebenaran: `~/workspace/kades-study/gate1-approval-package.md`
  (keputusan G1-R01–R18, pertanyaan G1-Q1–Q15) dan
  `gate1/a3-architecture-validation.md` (validasi A3 Gate 1).
- Supabase produksi: proyek "nobi Project" yang SUDAH ADA, org nobinubi
  (FREE), ref `bfwtjoznirrnkkpzunzo`, region Tokyo ap-northeast-1 (Nano).
  Jangan buat proyek baru, jangan pindah region.
- Repo produksi: `nobitanub/kadesa` (org nobitanub).

## 0. Ringkasan eksekutif

Gate 2 membangun **fondasi** yang disetujui Gate 1: auth, workspace, RLS,
module registry, dan skema billing — di atas arsitektur yang sudah
divalidasi terhadap prototipe Space v1–v1.2. Tidak ada keputusan inti Gate 1
yang dibatalkan. Tiga hal yang berubah sejak Gate 1 dan membentuk dokumen
ini:

1. **G1-R18 (nobi, 2026-12-08): data lokal TETAP + auto-sinkron.**
   ADR 0003 diamendemen. Gate 2 merancang mesin sinkron offline-first —
   rincinya di ADR 0010 (baru).
2. **G1-Q1 dijawab (nobi, 2026-12-08): pembayaran MANUAL.** Skema billing
   Gate 2 dirancang untuk manual, webhook provider ditunda — rincinya di
   ADR 0011 (baru).
3. **Legal review BELUM dijawab** (nobi minta penjelasan dulu). Produksi
   dilarang sebelum review selesai; Gate 2 tetap jalan, tetapi tidak ada
   data nyata dan tidak ada fitur gated (`resident_contacts`).

Gate 2 **bukan** MVP lengkap (Gate 3), **bukan** PWA penuh (Gate 4),
**bukan** deploy Vercel produksi (Gate 6). Yang tidak dibangun di Gate 2
ada di §10.

---

## 1. Validasi ARCHITECTURE.md terhadap pembelajaran prototipe

### 1.1 Tujuh keputusan inti — DIPERTAHANKAN (Gate 1 §1.1)

| # | Keputusan | Validasi prototipe |
|---|---|---|
| 1 | Modular monolith (ADR 0001) | 32 aksi + 10 halaman hidup dalam satu artifact tanpa kebutuhan layanan terpisah; yang rapuh hanya batas *di dalam* monolit (`actions.ts` tunggal) → diperkuat ADR 0002, bukan pemisahan layanan |
| 2 | Next.js App Router + TypeScript strict | Model "satu sumber kebenaran server" terbukti (perubahan profil tercermin di semua tempat tanpa muat ulang di v1.2); bug validasi justru lahir saat validasi hanya di client (M-3 v1.2) → Zod server sebagai sumber kebenaran |
| 3 | Supabase (PostgreSQL + Auth + Storage privat) | Semua batasan prototipe adalah *ketiadaan* Supabase: tanpa Auth, RLS, Storage, Realtime, audit server-side |
| 4 | Server Actions + Zod + `ActionResult<T>` | Pola aksi terbukti 32 aksi / 20 build tanpa regresi server; nama diselaraskan ke API_CONTRACT §4 (kanonik), nama prototipe tidak dibawa |
| 5 | RLS defense-in-depth + otorisasi server-side | Pola UI "tombol di luar hak tidak ditampilkan" terbukti benar, tetapi di prototipe hanya kosmetik (sakelar peran bisa dikembalikan) → di produksi ditambah penegakan server-side |
| 6 | PWA: cache app shell + public only | Tiruan push lewat timer lokal dilarang (handoff §8.4); tanpa push di MVP (ADR 0007); draf offline hanya risiko rendah (PWA_SPEC §4) |
| 7 | Modul: Candidate aktif / Governance dormant / Billing bounded context terpisah | Disiplin "dormant" terbukti bisa dijaga (grep 0 hit "Governance" di UI 20 build); di produksi ditambah guard server-side + tidak ada rute Governance aktif |

### 1.2 Tiga belas pembelajaran prototipe — status di Gate 2

| # | Pembelajaran (Gate 1 §1.4) | Status Gate 2 |
|---|---|---|
| 1 | "Terlambat": `due_at < hari ini` (Asia/Jakarta) | Aturan domain di `features/tasks/` + util tanggal; uji T-2 (Gate 5) |
| 2 | "Tepat waktu" dari `task_status_history` (`changed_at <= due_at`) | `task_status_history` wajib ditulis server di setiap `changeTaskStatus`; metrik tanpa jejak dilarang |
| 3 | KPI dari data + taut ke halaman terfilter, definisi sama | `getOperationalSummary` + agregat workspace-scoped; tautan memakai filter yang sama definisinya |
| 4 | Larangan persen gabungan; donut tengah = angka jumlah | Aturan konten di `lib/` + uji regresi konten; "X dari 4 tahap selesai" |
| 5 | Export CSV: label asal data + BOM/CRLF/RFC 4180 + modal pratinjau; export = Server Action | `exportOperationalReport` server-side + audit; bukan blob client-side |
| 6 | Toast "Urungkan" 8 detik; checkbox kembali ke status sebelumnya | Pola UX dipertahankan; di produksi = aksi kompensasi server, bukan rollback state lokal |
| 7 | Focus trap + focus restore; konfirmasi hapus menyebut dampak eksplisit | Acceptance criteria aksesibilitas (QA_TEST_PLAN §3) |
| 8 | Avatar inisial, bukan foto orang | `photo_path` dipertahankan nullable tanpa UI upload di MVP (G1-R03); avatar tetap inisial |
| 9 | Backfill seed idempoten (isi yang kosong saja) | Pola dipakai untuk seed dev/staging; dilarang pencocokan judul (G1-R15) |
| 10 | Tren desktop-only (`lg` 1024 px); kalender mini + kartu Tim + pencarian berkelompok | Tren `hidden lg:block`; KPI 4 kolom mulai `md` 768 px (G1-R14 amandemen) |
| 11 | KPI 4 kolom mulai tablet 768 px (`md:grid-cols-4`) | Token layout produksi |
| 12 | Label status kanonik ("Terjadwal", "Belum dimulai", "Dikerjakan", "Dijeda", "Diarsipkan") | Satu tabel kanonik enum ↔ label UI; sinonim dilarang |
| 13 | Tombol di luar hak peran **tidak ditampilkan** (bukan disabled) + penegakan server-side | Pola UI + guard kapabilitas di setiap Server Action |

### 1.3 Sepuluh pola prototipe yang DITOLAK — status di Gate 2

| # | Pola ditolak (Gate 1 §1.5) | Pengganti Gate 2 | Catatan perubahan |
|---|---|---|---|
| 1 | Data lokal per perangkat, tanpa sinkronisasi | Supabase PostgreSQL + RLS **+ sinkron offline-first (ADR 0010)** | **DIUBAH oleh G1-R18:** data lokal tidak lagi ditolak total — dipertahankan sebagai salinan kerja + auto-sinkron; yang ditolak hanyalah lokal sebagai pengganti auth/peran |
| 2 | Sakelar peran demo 6 peran + banner DEMO | Supabase Auth + membership + kapabilitas server-side | Tetap ditolak total; tidak ada "lihat sebagai" di produksi |
| 3 | Tanpa login / form login palsu | Login sungguhan (email+password, reset, undangan bertoken) | S01–S03 di Gate 2 |
| 4 | Seed relatif hari buka pertama | Seed absolut dev/staging + `is_seed`; produksi mulai kosong + empty state + panduan 3 langkah | Tetap; produksi tanpa baris seed (G1-R15) |
| 5 | Dokumen = metadata contoh, tanpa upload | Storage bucket privat + signed upload URL (3 langkah) | Implementasi Gate 2/3 |
| 6 | Export CSV blob client-side | Export server-side + audit log + batas kapabilitas | — |
| 7 | "Aktivitas Terbaru" sebagai audit | `audit_logs` append-only + `module_audit_events` | Skema Gate 2; UI S19 Gate 3 |
| 8 | Tiruan push / lonceng = jumlah aktivitas | `notifications` + `read_at`; badge = count `read_at IS NULL`; tanpa push di MVP | — |
| 9 | Pencarian client-side atas data lokal | Pencarian server-side, workspace-scoped, pagination | — |
| 10 | "Data saya" = salinan lokal perangkat | Pemisahan tegas: workspace demo hanya dev/staging; produksi = workspace nyata + empty state | **Diperhalus G1-R18:** produksi punya salinan lokal, tetapi salinan itu terikat workspace nyata + akun, tersinkron, dan dihapus saat logout/ganti akun — bukan "data saya" perangkat yang terpisah dari server |

### 1.4 Koreksi dokumen D-1–D-5 (Gate 1 §1.6) — status

| # | Koreksi | Status di dokumen ini |
|---|---|---|
| D-1 | ARCHITECTURE.md §4: hapus baris stray `├──` kosong di `features/`; pisahkan domain bisnis vs kapabilitas platform | **Diterapkan di §3** (struktur final di bawah memisahkan `features/` domain bisnis vs `core/` kapabilitas platform) |
| D-2 | DATA_MODEL.md §6: catatan Auditor vs resident contacts — fitur §4 gated, tidak ada di MVP | Dicatat di §7.3 dan §10; kalimat hanya berlaku bila §4 kelak disetujui |
| D-3 | `candidate_profiles.photo_path` | Diputuskan G1-R03: dipertahankan nullable, tanpa UI upload di MVP |
| D-4 | DEPLOYMENT_VERCEL.md §2: variabel payment provider + webhook secret | **Diubah oleh jawaban G1-Q1:** tidak ada variabel provider di Gate 2; `.env.example` berisi placeholder berkomentar (ADR 0011 §5). Bukan lagi blocker Gate 2 |
| D-5 | API_CONTRACT.md §4: pemetaan `getDashboard` + aksi demo `seedDemo`/`clearAll` (dev/staging only) | `getDashboard` = komposisi read Server Component + `getOperationalSummary` (bukan satu aksi raksasa); `seedDemo`/`clearAll` hanya dev/staging, dilarang di produksi — ditegakkan lewat guard environment di §4.3 |

### 1.5 Koreksi penomoran layar (G1-R01)

Penomoran A3 Gate 1 §5.3 (S01 = Dashboard, dst.) **salah ID-nya**;
penomoran kanonik = UX_SPEC S01–S22 (S01 Login, S02 Reset password, S03
Invite acceptance, S04 Dashboard, S05 Profil Calon, S06 Visi-misi, dst.).
Dokumen ini memakai penomoran kanonik. Hitungan kanonik: TERBUKTI 9 ·
SEBAGIAN 6 · BELUM 4 (G1-R02/R17).

---

## 2. Stack final Gate 2

| Lapisan | Pilihan | Status |
|---|---|---|
| Framework | Next.js App Router | Final |
| Bahasa | TypeScript strict (tanpa `any` tanpa penjelasan) | Final |
| UI | Tailwind + shadcn/ui | Final |
| Form | React Hook Form + Zod (Zod server = sumber kebenaran) | Final |
| Database | Supabase PostgreSQL + RLS di semua tabel tenant | Final — proyek "nobi Project" yang sudah ada (ref `bfwtjoznirrnkkpzunzo`, Tokyo) |
| Auth | Supabase Auth (email+password, reset, undangan bertoken) | Final |
| Storage | Supabase Storage, bucket privat, signed URL | Final |
| Charts | Recharts | Final |
| PWA | Serwist / service worker kompatibel; cache app shell + public only | Final (fondasi Gate 2; offline penuh Gate 4) |
| Realtime | Supabase Realtime selektif (per-workspace, data operasional saja) | Final (ADR 0007) |
| Sinkron offline | IndexedDB + outbox + `syncPush`/`syncPull` | Final desain (ADR 0010); fondasi Gate 2 |
| Testing | Vitest, React Testing Library, Playwright | Final |
| Hosting | Vercel (Preview + Production terpisah) | Final (deploy Gate 6, bukan Gate 2) |
| Source | GitHub, org `nobitanub`, repo `nobitanub/kadesa` | Final |
| Payment provider | **TIDAK ADA di MVP** — pembayaran manual | Diputuskan nobi (G1-Q1); webhook ditunda (ADR 0011) |

**Versi package final** (Next.js, Supabase JS, Serwist, Zod, dsb.) dicatat
saat scaffold — ARCHITECTURE.md §3 sudah memerintahkan verifikasi versi
sebelum memilih versi final. Daftar versi final menjadi lampiran scaffold
Gate 2, bukan bagian dokumen ini (lihat Keputusan Terbuka K-5).

**Token visual produksi:** UX_SPEC §1 — navy `#14213D`, action blue
`#2563EB`, accent teal `#0F766E`, background `#F5F7FB`, surface `#FFFFFF`,
teks `#172033`/`#667085`, success/warning/danger
`#15803D`/`#D97706`/`#DC2626`, border `#E5EAF2`, radius 12–16 px.
Navy Space `#0B1E3D` hanya kulit prototipe (ADR 0009 masih DRAFT, G1-Q6
belum dijawab — rekomendasi A0 tetap `#14213D`).

---

## 3. Struktur folder final + aturan impor CI (ADR 0002)

Struktur ini menerapkan koreksi D-1: `features/` hanya berisi **domain
bisnis**; kapabilitas lintas-domain tinggal di `core/` (bukan dicampur di
`features/` seperti ARCHITECTURE.md §4 awal).

```text
kadesa/
├── app/
│   ├── (public)/
│   │   └── page.tsx                 # landing; (public)/profil/[slug] STRUKTUR SAJA, tidak aktif (S20 pasca-MVP)
│   ├── (auth)/
│   │   ├── login/page.tsx           # S01
│   │   ├── reset-password/page.tsx  # S02
│   │   └── invite/[token]/page.tsx  # S03
│   ├── (app)/
│   │   ├── layout.tsx               # guard: sesi + membership + entitlement Candidate
│   │   ├── dashboard/page.tsx       # S04
│   │   ├── profil/page.tsx          # S05 (fondasi Gate 2; halaman penuh Gate 3)
│   │   ├── visi-misi/page.tsx       # S06 (fondasi Gate 2; halaman penuh Gate 3)
│   │   ├── program/page.tsx         # S07/S08 (fondasi; halaman penuh Gate 3)
│   │   ├── agenda/page.tsx          # S09/S10/S11 (fondasi; halaman penuh Gate 3)
│   │   ├── tugas/page.tsx           # S12/S13 (fondasi; halaman penuh Gate 3)
│   │   ├── tim/page.tsx             # S14 (fondasi; halaman penuh Gate 3)
│   │   ├── dokumen/page.tsx         # S15 (fondasi; halaman penuh Gate 3)
│   │   ├── laporan/page.tsx         # S16 (fondasi; halaman penuh Gate 3)
│   │   ├── notifikasi/page.tsx      # S17 (fondasi; halaman penuh Gate 3)
│   │   ├── audit/page.tsx           # S19 (fondasi skema; UI read-only Gate 3)
│   │   ├── modul/page.tsx           # S21 (kerangka: Candidate aktif, Governance "tersedia/terkunci")
│   │   └── pengaturan/page.tsx      # S18 (fondasi; lengkap Gate 2/3)
│   ├── api/
│   │   └── health/route.ts          # GET /api/health (status minimal + build id; tanpa env/URL DB)
│   ├── globals.css
│   ├── layout.tsx
│   └── manifest.ts
├── components/
│   ├── ui/                          # shadcn/ui (primitif saja)
│   ├── shell/                       # sidebar/topbar/bottom-nav (5 item, G1-R14)
│   ├── dashboard/
│   ├── forms/
│   └── data-display/
├── features/                        # DOMAIN BISNIS — satu domain = satu folder
│   ├── candidate/                   # Modul Calon (aktif default, satu-satunya modul bisnis MVP)
│   │   ├── profile/                 # S05
│   │   ├── vision-mission/          # S06
│   │   ├── programs/                # S07/S08
│   │   ├── agenda/                  # S09/S10/S11
│   │   ├── tasks/                   # S12/S13 (+ task_status_history)
│   │   ├── team/                    # S14 (anggota; undangan di workspace)
│   │   ├── documents/               # S15
│   │   ├── reports/                 # S16
│   │   └── dashboard/               # S04 (KPI dari data, kesiapan 4 tahap)
│   ├── governance/                  # DORMAN — lihat §5; folder berisi katalog + guard saja
│   └── billing/                     # Bounded context terpisah — lihat §8 (skema Gate 2, checkout Gate 3)
│       ├── catalog/                 # plans + price versions (snapshot immutable)
│       ├── subscriptions/
│       ├── invoices/
│       ├── payments-manual/         # verifikasi manual (ADR 0011)
│       └── reconciliation/          # reconcile manual + audit
├── core/                            # KAPABILITAS PLATFORM (lintas-domain)
│   ├── modules/                     # katalog modul, entitlements, aktivasi, module_audit_events
│   ├── workspace/                   # workspace, membership, invitations, settings
│   ├── auth/                        # Supabase Auth, sesi, reset, undangan bertoken
│   ├── audit/                       # audit_logs append-only
│   ├── notifications/               # in-app (read_at), email opsional P1
│   └── sync/                        # mesin sinkron offline-first (ADR 0010): outbox, IndexedDB, konflik
├── lib/
│   ├── supabase/                    # client server (request-scoped) + browser (hanya operasi aman eksplisit)
│   ├── permissions/                 # capability helpers (satu sumber kebenaran matriks peran)
│   ├── validations/                 # skema Zod bersama (judul 3–120, deskripsi maks 5.000, dst.)
│   ├── domain/                      # rumus domain: overdue, "tepat waktu", progres program, label kanonik
│   ├── utils/
│   └── env.ts                       # validasi env saat boot; service-role key dilarang di browser
├── hooks/
├── types/
├── public/
│   ├── icons/
│   └── images/
├── supabase/
│   ├── migrations/                  # 0001 platform → 0002 Modul Calon → 0003 audit/notifikasi
│   │                                # → 0004 RLS + Storage policies → 0005 seed sintetis (dev/staging)
│   │                                # → 0006 sync version → 0007 sync_operations → 0008 sync_tombstones
│   │                                # → 0009 billing (13 tabel) → 0010 events.program_id nullable (G1-R06)
│   ├── seed.sql                     # seed absolut dev/staging saja; TIDAK ADA seed produksi
│   └── config.toml
├── tests/
│   ├── unit/
│   ├── integration/                 # RLS per tabel tenant-scoped (positif + negatif)
│   └── e2e/
├── docs/                            # salinan dokumen Gate 1/2 yang relevan (bukan sumber kebenaran baru)
├── middleware.ts                    # guard sesi + workspace (cookie-based, tanpa token di localStorage)
├── next.config.ts
├── package.json
└── .env.example                     # hanya var Supabase + placeholder provider berkomentar (ADR 0011 §5)
```

### Aturan impor CI (ADR 0002 — ditegakkan, bukan dianjurkan)

1. Setiap domain di `features/<domain>/` punya `actions.ts`,
   `services.ts`, `validations.ts`, `types.ts` sendiri.
2. **UI hanya boleh mengimpor Server Action** — tidak boleh mengimpor
   service/DB langsung. Pelanggaran = gagal CI.
3. **Service satu domain dilarang mengimpor service domain lain.**
   Penulisan lintas-domain hanya lewat fungsi eksplisit di `core/modules/`
   (aktivasi/entitlement) atau lewat service/action yang didokumentasikan.
   Pengecualian yang diizinkan dan dicatat di CI: `features/*` boleh
   mengimpor `core/*` dan `lib/*`; `core/*` tidak boleh mengimpor
   `features/*` (kecuali `core/modules` membaca katalog modul).
4. Penegakan: aturan impor ESLint (`no-restricted-imports` / plugin
   boundaries) + skrip CI yang memindai impor silang + grep larangan
   (`governance` di luar `features/governance` + `core/modules`,
   `service_role` di luar `lib/supabase/server`, `localStorage` untuk
   data — lihat §5 dan §6).
5. Setiap Server Action baru wajib punya: entri kontrak (API_CONTRACT §4
   atau adendum Gate 2 §4.3), skema Zod server, uji kapabilitas
   (positif + negatif). Tanpa ketiganya, CI menolak.

---

## 4. Jalur mutasi: Server Actions + Zod

### 4.1 Urutan penegakan (tanpa kecuali, API_CONTRACT §1)

Setiap operasi: (a) resolve user dari sesi; (b) resolve keanggotaan aktif
di workspace **dari server**, bukan payload; (c) cek kapabilitas peran;
(d) validasi payload Zod; (e) eksekusi tenant-scoped (`workspace_id`
dari sesi/keanggotaan, **tidak pernah** dari payload client);
(f) tulis audit bila disyaratkan; (g) kembalikan `ActionResult<T>`.

Bentuk hasil standar (API_CONTRACT §2):

```ts
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string[]> } };
```

Tanpa stack trace, error SQL, secret, atau detail otorisasi internal.
Route Handlers hanya untuk `GET /api/health`, alur upload bertanda tangan,
dan integrasi eksternal. Webhook provider **tidak ada** di MVP (ADR 0011).

### 4.2 Nama aksi kanonik (API_CONTRACT §4)

Nama prototipe (`addTask`, `setTaskStatus`, `addEvent`, dst.) adalah
internal Space dan **tidak dibawa**. Nama produksi: `createTask`,
`changeTaskStatus`, `createEvent`, `createProgram`,
`updateCandidateProfile`, `upsertVisionMissionItem`,
`reorderVisionMissionItems`, `createDocumentUploadUrl`,
`completeDocumentUpload`, `getOperationalSummary`,
`exportOperationalReport`, dst. (katalog lengkap di API_CONTRACT §4 +
Gate 1 §4.2).

### 4.3 Kesenjangan kontrak yang dilengkapi Gate 2 (G1-R12, A3 R-7)

API_CONTRACT §4 tidak mencantumkan aksi hapus dan transisi status program.
Gate 2 melengkapi (default = arsip/batal, bukan hapus):

| Aksi tambahan | Semantik |
|---|---|
| `deleteTask` | = `changeTaskStatus(→cancelled)` + mesin status server-side; bukan hard delete |
| `deleteEvent` | = `cancelEvent`; bukan hard delete |
| `deleteProgram` | = `archiveProgram`; data tidak hilang |
| `updateProgramStatus` | Transisi status program selain arsip (`idea → planned → active → paused/completed`) |
| `updateDocumentMetadata` | Ubah metadata dokumen (judul/kategori/visibilitas) |
| `deleteVisionMissionItem` | Hard delete yang diizinkan, dengan guard minimal 1 misi |
| `deleteDocument` | Sudah di kontrak; hard delete yang diizinkan |
| `syncPush` / `syncPull` | Transport sinkron (ADR 0010 §8) — **butuh konfirmasi A0 (K-1)** |
| `verifyManualPayment` | Verifikasi pembayaran manual + dual-control (ADR 0011 §3) — implementasi Gate 3, kontrak dicatat Gate 2 |

**Larangan hard delete** (G1-R12): tidak ada hard delete untuk
tugas/agenda/program. Workspace tidak pernah dihapus sebagai efek samping
expiry/suspensi; penghapusan workspace hanya Owner + arsip, bukan hapus
data (G1-R09: workflow tata kelola data terpisah, bukan soft-delete).

### 4.4 Mesin status (ditegakkan server)

- Tugas: `todo → in_progress → blocked/done/cancelled`; setiap transisi
  ditulis ke `task_status_history` (sumber "tepat waktu").
- Agenda: `planned → confirmed → completed/cancelled`; `completed` wajib
  lewat `recordEventOutcome`.
- Program: `idea → planned → active → paused/completed/archived`.
- Visi/misi & profil: `draft ↔ published` per baris; edit butir published
  → hanya butir itu kembali `draft`.
- Urungkan (undo) = pola client-side (snapshot + toast 8 detik + mutasi
  kompensasi server). Tidak ada endpoint `undo*`.

### 4.5 Operasi demo — dilarang di produksi

`seedDemo`, `clearAll`, `setDemoRole` **tidak ada** di API produksi.
Seed/clear hanya di dev/staging, dijaga oleh guard environment
(`NODE_ENV`/`APP_ENV` + pengecekan server bahwa target bukan proyek
produksi) — bukan sekadar tidak adanya tombol di UI.

---

## 5. Batas modul: Candidate aktif, Governance DORMAN

### 5.1 Yang aktif di MVP

- **Candidate** — satu-satunya modul bisnis aktif: profil, visi-misi,
  program, agenda, tugas, tim, dokumen, laporan, dashboard (S04–S19
  kecuali yang ditunda).
- **Core Platform** — `core/modules` (katalog, entitlements, aktivasi),
  `core/workspace`, `core/auth`, `core/audit`, `core/notifications`,
  `core/sync`.
- **Billing** — bounded context terpisah (§8): skema + katalog di Gate 2,
  checkout Gate 3. Billing tidak pernah membaca harga dari client;
  Candidate/Governance tidak mengimplementasikan logika pembayaran.

### 5.2 Governance DORMAN — arti operasional

"Dorman" berarti **tidak ada kode workflow Governance yang dieksekusi**,
bukan sekadar disembunyikan di UI:

1. Tidak ada rute Governance yang terdaftar aktif di MVP (S22 tidak
   diimplementasikan; S21 menampilkan Governance sebagai
   "tersedia/terkunci").
2. Tidak ada Server Action workflow Governance; tidak ada tabel Governance
   aktif (tidak ada tabel `resident_contacts` — gated, §7.3).
3. `features/governance/` di Gate 2 hanya berisi: entri katalog modul
   (`key: governance`, `availability: planned`), guard entitlement yang
   menolak aktivasi, dan penanda "terkunci" untuk S21. Bila folder ini
   tumbuh melewati itu, CI gagal (grep + aturan impor §3).
4. Tidak ada konversi otomatis Calon → Governance. Hasil pemilu tidak
   memicu aktivasi, biaya, migrasi, atau penghapusan data. Penggunaan
   ulang data kelak hanya lewat salinan eksplisit terkontrol (selektif,
   pratinjau, persetujuan, provenance, audit) — dan itu pun pasca-MVP
   dengan kontrak terpisah.
5. Setiap route/action memeriksa entitlement modul aktif; feature flag UI
   **bukan** kontrol keamanan (ADR 0004).

### 5.3 Module registry (Gate 2)

Tabel: `modules` (katalog; baca publik, tulis server-only),
`workspace_modules` (entitlement; anggota aktif baca, hanya Owner ubah),
`module_audit_events` (anggota aktif baca, server-only tulis).
Candidate aktif default saat workspace dibuat; Governance
`available` di katalog tetapi `status` tidak pernah `active` di MVP.
Perubahan entitlement tercatat di `module_audit_events` + `audit_logs`
(kapabilitas aktivasi modul eksplisit = Owner saja, A5 T-4).

---

## 6. Auth, workspace, sesi (ADR 0003 yang diamendemen G1-R18)

- **Supabase Auth**: email+password, reset password, undangan bertoken
  (`token_hash`, tidak pernah menyimpan token mentah; `expires_at`;
  `invitations.status` = `pending/accepted/expired/revoked` + `revoked_at`,
  Gate 1 T-1).
- **Membership**: `memberships` (6 peran: owner/admin/editor/coordinator/
  member/auditor; status `invited/active/suspended`; unique
  `workspace_id + user_id`). Owner tidak dapat dihapus/dinonaktifkan;
  `suspendMember` wajib alih tugas aktif; tidak ada `deleteMember`.
- **Matriks peran produksi** = API_CONTRACT §3 + DATA_MODEL §6 + R-12-11
  + tambahan A5 (G1-R05): T-1 capability `Publish public content`
  terpisah (Owner/Admin saja); T-2 definisi operasional
  "limited"/"assigned" (Koordinator/Anggota: hanya yang ditugaskan);
  T-3 capability billing eksplisit (default Owner); T-4 capability
  aktivasi modul eksplisit (Owner saja). **Matriks Space BUKAN matriks
  produksi.**
- **Sesi (A5 T-5/T-6/T-7, mengikat Gate 2):** MFA Owner/Admin + verifikasi
  email wajib; kebijakan sesi tertulis (masa berlaku, refresh, pencabutan
  saat membership suspended, "revoke all sessions" untuk Owner);
  auth cookie-based SSR — **larangan token di localStorage**.
- **Amandemen G1-R18 atas ADR 0003:** yang ditolak total hanyalah
  penyimpanan lokal sebagai pengganti autentikasi/peran. Sebagai lapisan
  data offline-first, penyimpanan lokal justru **diwajibkan** — desainnya
  di ADR 0010. Sakelar peran demo tetap dihapus total; tidak ada mode
  "lihat sebagai"; tidak ada bypass login.
- **Rate limit & audit login (A5 T-8):** nilai rate limit per endpoint +
  audit login gagal + alert brute-force — nilai pastinya ditetapkan di
  implementasi Gate 2 (lihat Keputusan Terbuka K-8).

---

## 7. Data model & RLS Gate 2

### 7.1 Migrasi Gate 2 (berurutan, Supabase)

Sesuai Gate 1 §3.4 M-3, produksi mulai dari database kosong + migrasi SQL
berurutan. Data Space **tidak** dimigrasi otomatis (M-1); jalur manual
hanya impor CSV terpandu bila nobi meminta (G1-R10, Gate 3).

| Migrasi | Isi |
|---|---|
| 0001 platform | `modules`, `workspace_modules`, `module_audit_events`, `profiles`, `workspaces`, `memberships`, `invitations` |
| 0002 Modul Calon | `candidate_profiles`, `vision_mission_items`, `programs`, `events`, `tasks`, `task_status_history`, `documents` (+ delta T-1–T-8, K-1, K-2 Gate 1 §3.2) |
| 0003 audit/notifikasi | `audit_logs`, `notifications` |
| 0004 RLS + Storage | RLS + policies semua tabel tenant + Storage policies (prefix `workspace_id/...`, signed URL berumur pendek) |
| 0005 seed sintetis | Seed absolut dev/staging saja (`is_seed=true`); **tidak ada seed produksi** |
| 0006 sync version | Kolom `version` (ADR 0010) |
| 0007 sync_operations | Tabel idempotensi push (ADR 0010) |
| 0008 sync_tombstones | Tombstone hapus, retensi 30 hari (ADR 0010) |
| 0009 billing | 13 tabel billing (ADR 0011) |
| 0010 program_id | `events.program_id` nullable (G1-R06) |

Delta Gate 1 yang masuk 0002: `invitations.status` + `revoked_at`;
partial unique index tepat 1 visi per workspace
(`UNIQUE (workspace_id) WHERE kind='vision'`);
`candidate_profiles` + `vision_mission_items` + `published_at` nullable;
riwayat singkat = paragraf ke-2 `biography` (tanpa kolom baru);
`candidate_profiles.slug_is_manual boolean default false`;
enum kategori program 8 nilai + dokumen 6 nilai;
`documents.visibility` default `private`;
`events.owner_user_id` nullable; `events` + `participants`, `notes`;
`documents` + `note`, `file_hash` (sha256) nullable;
`is_seed boolean default false` di programs/events/tasks/documents;
`deleted_at timestamptz` nullable (soft-delete) di
programs/events/tasks/documents.
`workspaces.notification_prefs jsonb` allowlist (G1-R07) masuk 0001.
Penghapusan workspace **bukan** soft-delete (G1-R09).

### 7.2 RLS — kebijakan tertulis per tabel (A5 T-9, mengikat)

RLS aktif di **semua** tabel tenant; tidak ada service-role key di browser;
otorisasi peran diperiksa server-side **dan** RLS (defense-in-depth).
Setiap perubahan skema menyertakan RLS + policy dalam migrasi yang sama
(ADR 0004). Ringkas (SQL penuh di implementasi Gate 2):

- `modules`: baca publik, tulis server-only.
- `workspace_modules`: anggota aktif baca; hanya Owner ubah.
- `module_audit_events`: anggota aktif baca; server-only tulis.
- `profiles`: diri sendiri + anggota workspace yang sama.
- `workspaces`: anggota aktif; Owner saja update.
- `memberships`: anggota aktif baca; Owner/Admin ubah; Owner tidak dapat
  dihapus/dinonaktifkan.
- `invitations`: Owner/Admin; terima undangan via token server-only;
  `token_hash` tidak boleh di-SELECT peran aplikasi.
- `candidate_profiles` / `vision_mission_items`: anggota aktif; publik
  hanya bila published **dan** S20 ada (S20 pasca-MVP → publik ditahan).
- `programs` / `events` / `tasks`: anggota aktif; tulis sesuai matriks
  peran (Member: hanya tugas yang ditugaskan kepadanya; Auditor: tanpa
  tulis).
- `task_status_history`: server-only tulis.
- `documents`: mengikuti visibilitas (`private` → uploader + Owner/Admin;
  `team` → anggota aktif; `public` → **ditahan sampai S20**, G1-R08).
- `audit_logs`: Owner/Admin/Auditor baca; server-only append-only.
  Retensi audit log tertulis (A5 T-10 — nilai retensi lihat K-8).
- `notifications`: penerima sendiri saja; `read_at` boleh diupdate
  penerima.
- Storage: prefix path `workspace_id/...`, akses via signed URL berjangka.
- Billing: lihat ADR 0011 §1. `sync_operations` / `sync_tombstones`:
  server-only (ADR 0010 §8).

**Kasus uji RLS wajib (Gate 2/5):** lintas-workspace, eskalasi peran,
auditor read-only, dokumen `public` tidak bocor sebelum S20, service-role
tidak ada di bundle klien.

### 7.3 Yang TIDAK dibuat di Gate 2

- `resident_contacts` — **dorman, tidak dibuat**. Fitur gated (DATA_MODEL
  §4): hanya setelah privacy/legal review eksplisit + keputusan nobi
  (G1-Q15). Tanpa kolom `political_preference` / `support_score` / agama /
  etnis / kesehatan. Banned-field list + lint migrasi + grep CI
  (A5 T-12, R-3).
- Tidak ada tabel Governance aktif. Tidak ada endpoint Governance.
- Data demo Space tidak dimigrasi; seed produksi tidak ada.

---

## 8. Skema billing Gate 2 — ringkas (rincian: ADR 0011)

- 13 tabel DATA_MODEL §8 dibangun di migrasi 0009; `payment_webhook_events`
  dibuat tetapi **tidak dipakai** di MVP (tidak ada route webhook).
- Pembayaran MANUAL: transfer + verifikasi manual; entitlement hanya
  setelah pembayaran terverifikasi; nominal laporan diperiksa server
  terhadap snapshot invoice; dual-control verifikasi (A5 T-14) dengan
  pengecualian workspace satu anggota yang belum diputuskan (K-6).
- Harga locked; snapshot kontrak immutable; jumlah BIGINT rupiah; status
  langganan/invoice/pembayaran/cicilan independen; grace cicilan 7 hari;
  expiry/suspensi **tidak menghapus data**; auto-renew default OFF
  (Calon: tidak ada auto-renew sama sekali).
- Gate 2 = skema + katalog harga + helper server + operasi baca
  (`listSubscriptionPlans`, `getMySubscriptions`, `getSubscriptionDetails`,
  `listInvoices`, `getInstallmentSchedule`). Checkout + verifikasi manual +
  UI billing = Gate 3. **Jangan tampilkan harga di dashboard operasional.**

---

## 9. Mesin sinkron offline-first — ringkas (rincian: ADR 0010)

- **Lapisan lokal:** IndexedDB per workspace; localStorage hanya flag
  kecil non-data; token sesi tidak pernah di penyimpanan lokal.
- **Sumber kebenaran:** Supabase. Konflik → server menang, salinan lokal
  diawetkan di `sync_conflicts` dan ditampilkan ke pengguna; tidak ada
  penimpaan diam-diam.
- **Penanda:** per baris `sync_status` (`synced/pending/conflict/error`),
  `synced_at`, `client_id` (UUID, kunci idempotensi), `base_version`;
  per workspace `last_pull_at`/`pull_cursor`, `last_push_at`,
  `pending_count`. Server: kolom `version` (optimistic concurrency) di
  tabel domain yang disinkronkan.
- **Naik:** outbox FIFO di IndexedDB, `op_id` idempoten (tabel
  `sync_operations`), kirim lewat `syncPush` batch, melewati jalur
  mutasi normal (auth → membership → kapabilitas → Zod → mesin status).
- **Turun:** `syncPull` berbasis watermark `updated_at` + tombstone
  (`sync_tombstones`, retensi 30 hari); dipicu saat buka aplikasi,
  setelah push, oleh sinyal Realtime, atau manual.
- **Konflik:** per entitas (§6 ADR 0010); transisi status yang bertabrakan
  ditolak server, client tarik ulang.
- **Cakupan Gate 2:** baca offline + buat/ubah offline untuk
  tugas/agenda/program; profil/visi hanya baca offline (draf + publikasi
  online); dokumen, keanggotaan, billing, audit, notifikasi **tidak**
  offline. Logout/ganti akun menghapus salinan lokal pengguna itu.

---

## 10. Yang eksplisit BUKAN Gate 2

- ❌ Workflow bisnis Candidate lengkap (Gate 3) — Gate 2 hanya fondasi + skema.
- ❌ Modul Governance dalam bentuk apa pun kecuali folder dormant + entri katalog "terkunci".
- ❌ Checkout/pembayaran end-to-end (Gate 3, di atas fondasi manual ADR 0011).
- ❌ PWA offline penuh + hardening keamanan (Gate 4) — Gate 2 hanya fondasi sinkron (§9) + cache app shell.
- ❌ QA menyeluruh, rekonsiliasi billing, replay webhook, uji isolasi tenant (Gate 5) — tetapi rencana ujinya sudah disetujui Gate 1.
- ❌ Deploy Vercel produksi, persetujuan produksi, rollback (Gate 6).
- ❌ Fitur gated DATA_MODEL §4 (`resident_contacts`) — dilarang di semua gate sampai review privasi/legal + keputusan nobi.
- ❌ Mode demo produksi, sakelar peran, bypass login, data seed di produksi.
- ❌ Fitur apa pun yang mengandung Pilkada / dukungan / voting / profiling / microtargeting / skor dukungan — dilarang permanen di MVP.

---

## 11. Keputusan terbuka — butuh keputusan A0/nobi (tidak diputuskan sepihak)

| ID | Keputusan | Rekomendasi A3 | Dampak bila belum diputuskan |
|---|---|---|---|
| K-1 | Transport sinkron: `syncPush`/`syncPull` sebagai Server Actions batch, atau Route Handler khusus? | Server Actions batch (konsisten ADR 0006; satu jalur otorisasi) | Kontrak API + implementasi `core/sync` tidak bisa dimulai |
| K-2 | Resolusi konflik default: server-menang + salinan diawetkan (ADR 0010 §6), atau last-writer-wins? | Server-menang + salinan diawetkan (tidak ada data hilang diam-diam) | Perilaku UX konflik + risiko kehilangan edit pengguna |
| K-3 | Cakupan offline Gate 2: tugas/agenda/program saja (ADR 0010 §7), atau tambah profil/visi? | Tugas/agenda/program saja; profil/visi online (publikasi butuh kapabilitas `Publish`) | Lingkup `core/sync` + uji konflik |
| K-4 | Retensi tombstone sinkron 30 hari + tarik penuh bila lebih lama offline? | 30 hari (seimbang antara ukuran tabel dan perangkat lama offline) | Skema `sync_tombstones` + perilaku client lama-offline |
| K-5 | Versi final package (Next.js, Supabase JS, Serwist, Zod, dsb.) | Dipin saat scaffold setelah verifikasi versi + peer dependency (ARCHITECTURE.md §3) | Scaffold tidak bisa dimulai tanpa ini; A3 tidak memin versi tanpa verifikasi |
| K-6 | Dual-control verifikasi manual untuk workspace beranggotakan 1 orang (hanya Owner)? | Opsi: (a) Owner boleh verifikasi sendiri dengan audit bertanda `single_member_exception`; (b) ditahan sampai ada Admin kedua | Alur verifikasi manual Gate 3; memengaruhi onboarding workspace baru |
| K-7 | Bukti transfer: referensi teks saja, atau unggah file bukti (struk) di Gate 3? | Referensi teks di Gate 3; unggah bukti dipertimbangkan pasca-MVP (butuh alur Storage + moderasi) | Desain `subscription_payments` + UI lapor bayar |
| K-8 | Nilai operasional keamanan: rate limit per endpoint, retensi audit log (T-10), masa berlaku sesi (T-6)? | Ditetapkan di implementasi Gate 2 bersama A5/pengembang, lalu dicatat sebagai adendum | Kebijakan sesi + T-8/T-10 tidak bisa diuji tanpa nilai |
| K-9 | Enkripsi salinan lokal IndexedDB di perangkat bersama? | Tidak dijanjikan Gate 2; mitigasi: cakupan terbatas + hapus saat logout + tombol "Hapus salinan lokal" (risiko R-S3, §12) | Ekspektasi privasi pengguna perangkat bersama |

**Diteruskan dari Gate 1 (belum dijawab nobi, tetap terbuka):** G1-Q2
(legal review — blocker produksi), G1-Q4 (mode demo di produksi;
ADR 0008 tetap DRAFT), G1-Q5 (foto profil; rekomendasi tetap inisial,
G1-R03), G1-Q6 (token warna; ADR 0009 tetap DRAFT, rekomendasi
`#14213D`), G1-Q7 (preset Laporan 7 vs 30 hari), G1-Q8 (tren di mobile),
G1-Q9 (S20 pasca-MVP), G1-Q10 (notifikasi in-app saja vs + email),
G1-Q11 (export PDF), G1-Q12 (Governance tanpa tanggal), G1-Q13 (mulai
kosong; diperhalus G1-R18), G1-Q14 (region + provider sebelum Gate 3 —
region sudah Tokyo, provider diganti manual), G1-Q15
(`resident_contacts` tetap nonaktif).

---

## 12. Risiko Gate 2

| ID | Risiko | Mitigasi / status |
|---|---|---|
| R-4 (Gate 1) | Isolasi tenant belum pernah dibuktikan | Tes isolasi RLS = exit criteria Gate 2; data nyata dilarang sebelum lolos |
| R-5 (Gate 1) | Seluruh bukti Space lahir tanpa otorisasi server (32/32 aksi) | Tes matriks peran per operasi + tes bypass RLS di Gate 2 |
| R-6 (Gate 1) | Matriks peran produksi belum lengkap | G1-R05 (T-1–T-4) diberlakukan di §6 dokumen ini |
| R-S1 | **Baru (G1-R18):** konflik sinkron menimpa data pengguna diam-diam | ADR 0010: server-menang + salinan diawetkan + UI konflik; uji konflik eksplisit Gate 4/5 |
| R-S2 | **Baru:** antrean offline macet / duplikasi efek saat retry | `op_id` idempoten + `sync_operations`; operasi gagal tidak memblokir antrean |
| R-S3 | **Baru:** salinan lokal di perangkat bersama bisa dibaca pemegang perangkat | Cakupan entitas dibatasi (ADR 0010 §7); hapus saat logout; tombol "Hapus salinan lokal"; enkripsi perangkat ditunda (K-9) |
| R-S4 | **Baru:** perangkat lama offline (>30 hari) butuh tarik penuh | Perilaku dijelaskan di UI; bukan gagal diam-diam (K-4) |
| R-B1 | **Baru (manual):** verifikasi manual lambat / salah, bergantung manusia | Dual-control (ADR 0011 §3) + audit + nominal diperiksa server; risiko diterima lewat pilihan manual nobi |
| R-B2 | **Baru (manual):** workspace 1 anggota tidak bisa dual-control | Keputusan terbuka K-6; jangan diputuskan sepihak |
| R-2 (Gate 1) | Legal review belum ada | Blocker produksi, bukan blocker Gate 2; 18 pertanyaan A5 §5.2 diteruskan |
| R-3 (Gate 1) | `resident_contacts` selangkah dari profiling | Gated; banned-field list + lint migrasi + grep CI + gate aktivasi |
| R-7 (Gate 1) | Alur upload dokumen nol bukti | Desain 3 langkah + RLS Storage + tes MIME palsu di Gate 2 |
| R-8 (Gate 1) | Data Space dikira data produksi | M-1: tanpa migrasi otomatis; impor CSV terpandu hanya bila nobi meminta |
| R-12 (Gate 1) | Kesenjangan kontrak: aksi hapus + transisi status program | Dilengkapi di §4.3 dokumen ini |

---

## 13. Exit criteria Gate 2 (Gate 1 §5.5 — satu gagal = Gate tidak lolos)

1. Auth 5/5 skenario hijau (login, reset, undangan, penolakan peran,
   pencabutan sesi).
2. RLS semua tabel tenant-scoped lolos tes positif + negatif; tampering ID
   gagal; Storage privat tidak bisa di-bypass.
3. Matriks 6 peran hijau termasuk tes negatif server-side.
4. Candidate aktif default; Governance terkunci (tidak ada rute/action
   workflow; CI grep bersih).
5. Billing schema diterapkan; price snapshot immutable teruji.
6. Fondasi sinkron: skema `version` + `sync_operations` +
   `sync_tombstones` diterapkan; `syncPush`/`syncPull` lolos uji
   idempotensi + konflik dasar (uji konflik E2E penuh di Gate 4/5).
7. H-1–H-6 tertutup (atau dicatat resmi sebagai diterima A0 dengan alasan
   tertulis — bukan diam-diam).
8. TS strict, lint bersih (termasuk aturan impor §3), unit + integrasi
   hijau, build sukses, 0 console error di rute primer.
9. Tidak ada temuan keamanan Critical/High terbuka.
10. Tidak ada secret/key/password di repo, file, atau laporan.

---

## 14. Daftar ADR

| ADR | Status | Isi |
|---|---|---|
| 0001 | Accepted baseline (di `KADES/docs/adr/`) | Modular monolith |
| 0002 | Disetujui Gate 1 (teks di `gate1/a3-architecture-validation.md` §4) — **belum ada sebagai file** | Batas modul lewat struktur + impor CI |
| 0003 | Disetujui Gate 1, **diamendemen G1-R18** | Auth nyata Supabase; lokal sebagai pengganti auth/peran ditolak total; lokal sebagai lapisan offline-first diwajibkan |
| 0004 | Disetujui Gate 1 (teks Gate 1) — belum ada sebagai file | RLS defense-in-depth + guard entitlement |
| 0005 | Disetujui Gate 1 (teks Gate 1) — belum ada sebagai file | Data demo hanya dev/staging, seed absolut + `is_seed` |
| 0006 | Disetujui Gate 1 (teks Gate 1) — belum ada sebagai file | Server Actions + Zod satu-satunya jalur mutasi; nama kanonik API_CONTRACT |
| 0007 | Disetujui Gate 1 (teks Gate 1) — belum ada sebagai file | Realtime selektif + notifikasi in-app; tanpa push di MVP |
| 0008 | DRAFT (menunggu G1-Q4) | Mode demo di produksi: tidak ada (rekomendasi A0) |
| 0009 | DRAFT (menunggu G1-Q6) | Token produksi tetap UX_SPEC §1 `#14213D` |
| **0010** | **Diajukan Gate 2 (file baru, `gate2/architecture/`)** | **Mesin sinkron offline-first (G1-R18)** |
| **0011** | **Diajukan Gate 2 (file baru, `gate2/architecture/`)** | **Skema billing untuk pembayaran manual (tanpa provider di MVP)** |

Catatan kejujuran: ADR 0002–0009 belum ada sebagai file di
`KADES/docs/adr/` (hanya ADR 0001 yang ada di disk). Teksnya yang
disetujui Gate 1 hidup di `gate1/a3-architecture-validation.md` §4 dan
paket persetujuan §1.2–§1.3. Materialisasi ketiganya sebagai file
`.md` di repo produksi adalah tugas scaffold Gate 2 — dan file-file itu
harus disalin verbatim dari teks Gate 1 yang disetujui (dengan amandemen
G1-R18 pada 0003), bukan ditulis ulang dari ingatan. ADR 0010/0011 di
dokumen ini memakai nomor berikutnya yang belum dipakai dan tidak
membenturkan 0008/0009.

---

## 15. Jejak file yang ditulis (Gate 2, A3)

- `~/workspace/kades-study/gate2/architecture/gate2-architecture.md`
  (dokumen ini)
- `~/workspace/kades-study/gate2/architecture/ADR-0010-offline-first-sync.md`
- `~/workspace/kades-study/gate2/architecture/ADR-0011-manual-billing-schema.md`

Tidak ada file lain yang diubah. Space dashboard tidak disentuh. Tidak
ada deploy, checkout, Governance, provider billing, atau secret apa pun
yang ditulis.
