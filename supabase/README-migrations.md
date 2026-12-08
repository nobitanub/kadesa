# Kadesa — Gate 2 — Migrasi Database (Supabase PostgreSQL)

Migrasi SQL berurutan untuk fondasi produksi Kadesa: platform, Modul Calon,
audit/notifikasi, billing **manual**, RLS + Storage, seed sintetis, mesin
sinkron offline-first (G1-R18 / ADR 0010), dan patch policy QA Gate 2 (0008).
Sumber kebenaran: Paket Persetujuan Gate 1
(`~/workspace/kades-study/gate1-approval-package.md`, keputusan G1-R01–R18),
`KADES/docs/DATA_MODEL.md`, `API_CONTRACT.md`, `SECURITY_PRIVACY.md`,
`BILLING_SUBSCRIPTION_SPEC.md`.

> **Penyimpangan penomoran dari M-3 yang disengaja, dicatat di sini:**
> M-3 Gate 1 menetapkan 0001 platform → 0002 Modul Calon → 0003 audit/
> notifikasi → 0004 RLS + Storage → 0005 seed. Karena G1-Q1 sudah dijawab
> nobi (pembayaran **MANUAL**), skema billing (13 tabel, G1-R17) masuk Gate 2
> sebagai **0004_billing_manual.sql**, sehingga RLS + Storage bergeser ke
> **0005** dan seed ke **0006**. Isi M-3 tidak berubah, hanya nomornya
> bertambah satu. RLS tetap ada di migrasi yang sama dengan tiap tabel
> (ADR 0004); 0005 berisi penguat lintas tabel (Storage, token_hash, dan
> penegasan akhir RLS).
>
> **Penyimpangan penomoran dari ADR 0010 yang disengaja, dicatat di sini:**
> ADR 0010 mengusulkan tiga migrasi terpisah — 0006-sync (kolom `version`),
> 0007-sync-ops (`sync_operations`), 0008-sync-tombstones
> (`sync_tombstones`). Karena penomoran kanonik Gate 2 adalah 0001–0007,
> ketiganya digabung ke **0007_sync.sql** (ditambah `sync_conflicts` dari
> protokol sinkron §4). Isi ADR 0010 tidak berubah, hanya nomornya.

## 1. File

| # | File | Isi |
|---|---|---|
| 1 | `0001_platform.sql` | 7 tabel: `modules`, `workspaces`, `profiles`, `memberships`, `invitations`, `workspace_modules`, `module_audit_events`. Fungsi pembantu RLS (`is_active_member`, `member_role`, `is_workspace_owner`, `has_billing_access`), trigger `updated_at`, proteksi Owner, fungsi `accept_invitation()` (SECURITY DEFINER). Katalog modul awal: `candidate` available, `governance` planned (dorman). |
| 2 | `0002_modul_calon.sql` | 7 tabel: `candidate_profiles`, `vision_mission_items`, `programs`, `events`, `tasks`, `task_status_history`, `documents`. Delta Gate 1: T-2 (1 visi/workspace), T-3 (`published_at`), T-5 (`slug_is_manual`), T-6 (kategori 8/6), T-7 (`owner_user_id` nullable), T-8 (`participants`, `notes`, `note`, `file_hash`), K-1 (`is_seed`), K-2 (`deleted_at`), G1-R06 (`program_id` nullable), G1-R07 (`notification_prefs` ada di 0001). Trigger riwayat status tugas otomatis. |
| 3 | `0003_audit_notifikasi.sql` | 2 tabel: `audit_logs`, `notifications` (in-app saja, tanpa push; badge = `read_at IS NULL`). Keduanya append-only / tulis server-only. |
| 4 | `0004_billing_manual.sql` | 13 tabel billing + seed katalog harga terkunci (9 plan, 9 versi harga v1). Dirancang untuk **pembayaran manual** (transfer + bukti bayar + verifikasi manual, dual-control). `payment_webhook_events` dibuat tapi **tidak ditulis** di mode manual — webhook provider DITUNDA. |
| 5 | `0005_rls_storage.sql` | REVOKE `SELECT (token_hash)` untuk peran aplikasi; 2 bucket privat (`kadesa-documents`, `kadesa-payment-proofs`) + 7 policy Storage berawalan path `<workspace_id>/...`; view `gate2_rls_status`; penegasan akhir (migrasi GAGAL bila ada tabel tanpa RLS). |
| 6 | `0006_seed_sintetis.sql` | Seed demo **dev/staging saja** (lihat §4). |
| 7 | `0007_sync.sql` | Mesin sinkron offline-first (ADR 0010): kolom `version` di 5 tabel domain, indeks tarik `(workspace_id, updated_at)`, 3 tabel baru (`sync_operations`, `sync_conflicts`, `sync_tombstones`), trigger tombstone otomatis di `documents` + `vision_mission_items`, penegasan RLS akhir 0007. |
| 8 | `0008_policy_fixes.sql` | Patch policy temuan QA Gate 2 (F-02/F-03/F-13): `documents_update` membatasi Coordinator/Member pada dokumen yang ia unggah sendiri; `memberships_update`/`memberships_insert` menegakkan A5 C-4 (Admin hanya kelola Member/Editor/Coordinator); CHECK `invitations.role` tidak lagi mengizinkan `admin`. Tanpa tabel/policy baru — total tetap 32 tabel / 66 policy. |
| 9 | `0009_gate3.sql` | **Gate 3.** Pre-flight 0001–0008; tabel baru `platform_admins` + `rate_limit_counters` (total 34 tabel); kolom billing yang hilang di 0004 (`subscriptions.payment_method/idempotency_key/manual_payment_instructions_version`, `subscription_invoices.payment_window_ends_at/void_reason`, `subscription_payments.proof_uploaded_at/rejection_reason/bank_reference_note/approved_by/approved_at`); kolom `invitations` (pelacakan email + status `declined`); `profiles` FK ke `auth.users` + `active_workspace_id`; trigger `handle_new_user` + backfill; seed trigger `workspace_modules` + backfill; perbaikan trigger tombstone (guard EXISTS, G3-R02); Realtime `tasks`/`events`/`programs`; penegasan akhir. **Tidak ada seed data demo.** Jalankan SETELAH pre-flight §11.1 arsitektur Gate 3 lolos; seed `platform_admins` manual oleh nobi (minimal 2 orang) — bukan di migrasi. |
| — | `rollback/*_down.sql` | Rollback per migrasi (lihat §5). |

**Total: 32 tabel** (7 + 7 + 2 + 13 + 3). **RLS aktif di 32/32 tabel, 66 policy**
(59 policy tabel + 7 policy Storage). 0008 tidak menambah tabel/policy (3 policy
di-drop + dibuat ulang dengan nama yang sama; 1 CHECK diperketat), jadi total
tetap 32/66. `resident_contacts` **sengaja tidak dibuat** (dorman, gated —
menunggu privacy/legal review + G1-Q15).

**Gate 3 — 0009:** total menjadi **34 tabel** (32 + `platform_admins` +
`rate_limit_counters`). RLS aktif di 34/34 tabel (kedua tabel baru ber-RLS
tanpa policy peran aplikasi = server-only total). Pre-flight di dalam 0009
menolak jalan bila 0001–0008 belum live (kurang dari 32 tabel, ada tabel
tanpa RLS, bucket belum lengkap, atau `platform_admins` sudah ada).

## 2. Prasyarat

- Proyek Supabase yang **sudah ada**: "nobi Project", org `nobinubi` (FREE),
  ref `bfwtjoznirrnkkpzunzo`, URL `https://bfwtjoznirrnkkpzunzo.supabase.co`,
  region Tokyo (`ap-northeast-1`). **Jangan buat proyek baru, jangan pindah
  region.**
- Akses pemilik proyek (Dashboard Supabase). Tidak ada kredensial di repo
  ini dan tidak ada secret/key/password di file mana pun di folder ini.
- Database masih kosong (belum ada tabel/SQL/Auth yang diubah — status
  2026-12-08). Bila sudah ada tabel Kadesa dari percobaan lain, hentikan dan
  periksa dulu (migrasi ini idempoten untuk `CREATE TABLE IF NOT EXISTS` dan
  seed katalog, tapi policy duplikat akan error bila dijalankan 2x tanpa
  perubahan — 0005 memakai `DROP POLICY IF EXISTS` sehingga aman diulang).
- Legal review **belum selesai** — produksi dilarang sebelum review selesai,
  tetapi migrasi Gate 2 boleh dijalankan di proyek ini sebagai fondasi.

## 3. Cara menjalankan (Supabase Dashboard > SQL Editor)

1. Buka proyek "nobi Project" di Dashboard Supabase → **SQL Editor** →
   **New query**.
2. Jalankan file **satu per satu, berurutan** `0001` → `0008`, dengan
   copy-paste seluruh isi file ke editor lalu **Run**. Jangan menggabungkan
   file menjadi satu query besar (supaya pesan error menunjuk file yang
   tepat) dan jangan melompati urutan (0002–0004 dan 0007–0008 bergantung pada 0001).
3. Setelah tiap file, periksa pesan sukses. Bila satu file gagal, **berhenti**,
   baca pesan error, perbaiki penyebabnya, lalu ulangi file itu (sebagian
   besar pernyataan idempoten; bila ragu, jalankan rollback file tersebut
   dulu — lihat §5).
4. **0006 hanya untuk dev/staging.** Jangan jalankan di proyek produksi.
   Produksi mulai dari kosong + empty state + panduan setup 3 langkah.
5. **0009 (Gate 3):** jalankan pre-flight §11.1 arsitektur Gate 3 dulu
   (32 tabel + RLS + 2 bucket + `platform_admins` belum ada). Bila
   pre-flight gagal → STOP. Setelah 0009, periksa pesan
   `Pemeriksaan 0009 lolos`. Seed `platform_admins` manual oleh nobi
   (minimal 2 orang) — bukan di migrasi, bukan di aplikasi.
5. Verifikasi pasca-jalan (lihat §6).

Tidak ada langkah CLI/`supabase` di VM untuk menjalankan migrasi ini —
A4 tidak punya kredensial Supabase dan tidak menjalankan migrasi ke proyek
(eksekusi dilakukan lewat jalur parent/browser).

## 4. Seed sintetis (0006) — yang dibuat & yang tidak

Dibuat (idempoten, dicek lewat slug `desa-sukamaju-demo`; semua
`is_seed=true`; tanggal relatif terhadap `workspaces.created_at`):

- 1 workspace demo "Desa Sukamaju (Demo)" + modul Candidate aktif,
  Governance tersedia/terkunci.
- 1 profil calon (`draft`, "Calon Contoh", slug `calon-contoh`, tanpa foto),
  1 visi (`draft`) + 3 misi (`published`).
- 5 program (3 `active`, 1 `planned`, 1 `idea`), 5 agenda (2 hari ini,
  1 besok, 1 lusa+2, 1 kemarin `completed`), 6 tugas aktif (2 terlambat),
  6 baris riwayat status, 6 dokumen **metadata saja** (`storage_path` NULL).
- KPI hari-1 yang diharapkan: Agenda Hari Ini 2 · Tugas Aktif 6 ·
  Tugas Terlambat 2 · Program Berjalan 3.

Tidak dibuat (butuh pengguna Auth nyata / dibuat aplikasi):

- `memberships`/`profiles` — terikat `auth.users`. Setelah seed, buat akun
  Owner lewat Supabase Auth lalu buat membership Owner untuk workspace demo
  secara manual di dev.
- `notifications`, `audit_logs` — dibuat oleh aksi aplikasi.
- Langganan/billing untuk workspace demo — seed demo tidak dibuat untuk
  workspace berbayar (M-4).

Data Space **tidak** dimigrasi: seluruh teks seed ditulis baru dan generik.

## 5. Rollback

Jalankan file `rollback/` **dalam urutan terbalik** (0008 → 0001) di SQL
Editor. Catatan:

- `0008_down` mengembalikan policy 0001/0002 ke keadaan sebelum patch
  (mengembalikan celah F-02/F-03/F-13) — hanya untuk dev/staging.

- `0007_down` menghapus 3 tabel sinkron + kolom `version` + indeks tarik +
  trigger tombstone. Perangkat offline yang belum sinkron kehilangan
  jejak hapus keras — setelah rollback 0007, perangkat itu wajib tarik
  penuh. Hanya untuk dev/staging sebelum ada data nyata.
- `0006_down` hanya menghapus baris seed workspace demo; data non-seed aman.
- `0005_down` menghapus policy Storage + view + mengembalikan akses kolom
  `token_hash`; bucket **tidak** dihapus (hapus file dulu bila perlu).
- `0004_down`–`0001_down` menghapus tabel (**data ikut hilang**). Hanya
  untuk dev/staging kosong; jangan dipakai bila sudah ada data nyata.
  `0003_down` menghapus seluruh jejak audit — butuh persetujuan + cadangan.

## 6. Status verifikasi (jujur)

Yang **sudah** diperiksa di VM (8 Des 2026, tanpa kredensial Supabase):

- **Parse sintaks PostgreSQL**: ke-16 file (8 migrasi + 8 rollback) lolos
  `pglast.parse_sql` — 60 + 52 + 12 + 63 + 18 + 1 + 34 + 9 pernyataan migrasi
  dan 15 + 8 + 2 + 13 + 9 + 9 + 16 + 8 pernyataan rollback, 0 error parse.
- **Hitungan**: 32 tabel unik (7+7+2+13+3), 32 `ENABLE ROW LEVEL SECURITY`,
  66 `CREATE POLICY` (59 tabel + 7 Storage), 0 tabel `resident_contacts`.
  Kolom `version` hanya ditambahkan di 0007 (5 tabel domain); tidak ada
  duplikasi dari 0001–0006.
- **Kebersihan**: grep 0 hit untuk kata terlarang (Pilkada/voting/dukungan/
  profiling/microtargeting/`support_score`/`political_preference`/nama
  terlarang) dan 0 secret/key/password nyata — kata "service-role"/"secret"
  yang muncul hanya di komentar yang **membatasi** pemakaiannya ke sisi
  server (pola yang sama dengan 0001–0005).
- **Konsistensi delta Gate 1**: T-1–T-8, K-1, K-2, G1-R03/R06/R07/R08/
  R12/R15/R18 dan 13 tabel billing G1-R17 sudah dipetakan (lihat header
  tiap file).

Yang **belum** diperiksa (butuh eksekusi di Supabase):

- **Belum dijalankan di PostgreSQL/Supabase nyata.** Tidak ada Postgres
  lokal/Docker di VM ini, dan A4 tidak punya kredensial proyek. Yang
  belum terbukti sampai eksekusi: (a) `storage.buckets`/`storage.objects`
  + policy Storage diterima Dashboard; (b) `REVOKE SELECT (token_hash)`
  + fungsi `accept_invitation()`; (c) penegasan RLS akhir di 0005 lolos;
  (d) seed 0006 menghasilkan KPI hari-1 2/6/2/3; (e) perilaku RLS
  negatif (lintas-workspace, eskalasi peran, Auditor read-only, dokumen
  `public` tidak bocor) — itu pekerjaan uji Gate 2/5, bukan klaim file ini.
  Khusus 0007, yang juga belum terbukti sampai eksekusi + uji Gate 3/5:
  (f) replay batch push yang sama mengembalikan hasil tersimpan tanpa efek
  ganda (`sync_operations`); (g) trigger tombstone menulis baris saat hapus
  keras dokumen/misi; (h) konflik `open` tampil dan resolusi
  `keep_server`/`keep_client`/`merged` bekerja; (i) pull watermark +
  tombstone 30 hari tercermin di client; (j) `version` naik +1 di setiap
  mutasi bisnis (Server Action / Route Handler syncPush).
- **Jangan klaim migrasi ini "teruji"** sebelum langkah §3 + §6 selesai
  di Dashboard dan hasilnya dicatat (tangkapan layar / log SQL Editor).

## 7. Keputusan desain yang perlu diketahui pelaksana

- **Tulis server-only**: `audit_logs`, `notifications` (INSERT),
  `task_status_history` (INSERT langsung), `module_audit_events`, dan
  hampir semua tulis billing **tidak punya policy untuk peran aplikasi**.
  Server Action harus memakai service-role key **di sisi server** untuk
  menulisnya. Service-role key tidak pernah sampai ke browser (ADR 0004).
- **Kolom sinkron (G1-R18)**: `sync_status` (`pending`/`synced`/`conflict`/
  `error`) + `synced_at` ada di `workspaces` dan semua tabel domain
  (`candidate_profiles`, `vision_mission_items`, `programs`, `events`,
  `tasks`, `documents`). Nilai default `pending` (kecuali `workspaces`
  `synced`) — klien offline-first menandai `pending` sampai sinkronisasi
  berhasil; Supabase tetap sumber kebenaran. Mesin sinkron (arah,
  resolusi konflik, antrean offline) dirancang di luar migrasi ini.
- **Dokumen `public` ditahan (G1-R08)**: nilai enum dipertahankan, tetapi
  policy `documents_select` belum memberi cabang `public` sampai S20
  diputuskan. Jangan menambah policy publik tanpa keputusan itu.
- **Billing manual**: status pembayaran hanya berubah lewat rekonsiliasi
  manual yang sudah diverifikasi operator (dicatat `verified_by`/`verified_at` +
  `subscription_audit_logs`, dual-control T-14) — bukan dari redirect
  browser. `payment_webhook_events` kosong selama mode manual.
- **Harga terkunci**: 9 plan + 9 versi harga v1 di-seed di 0004
  (Candidate 3/6/9/12 bln Rp899rb/1,49jt/1,99jt/2,39jt; Governance 12 bln
  Rp3,6jt upfront atau 12×Rp350rb total Rp4,2jt; ekstensi 1/3/6 bln
  Rp199rb/499rb/899rb). Perubahan katalog tidak mengubah kontrak yang ada
  (snapshot immutable di `subscriptions`).
- **Hard delete**: hanya `documents` dan `vision_mission_items` yang punya
  policy DELETE (G1-R12). Tugas/agenda/program dihapus lewat status
  (`cancelled`/`archived`), bukan DELETE.
- **Path Storage** harus berawalan `<workspace_id>/...`; path yang segmen
  pertamanya bukan UUID workspace valid akan ditolak policy (fail-closed).
- **Mesin sinkron (0007, ADR 0010 + protokol sinkron Gate 2)**:
  `version` (`integer`, default 1) ada di `candidate_profiles`,
  `vision_mission_items`, `programs`, `events`, `tasks` — dinaikkan +1
  secara eksplisit oleh jalur mutasi server (Server Action untuk aksi
  biasa, Route Handler syncPush untuk push sinkron) di setiap mutasi
  bisnis; update penanda hasil sinkron (`sync_status`/`synced_at`) TIDAK
  menaikkan `version`. `sync_operations` = jejak idempotensi push (UNIQUE
  `workspace_id` + `client_op_id`, retensi 90 hari, server-only).
  `sync_conflicts` = salinan lokal yang kalah konflik, diawetkan (satu
  `open` per baris entitas; baca anggota aktif, resolusi lewat
  `syncResolveConflict`; tanpa DELETE policy). `sync_tombstones` = jejak
  hapus keras, retensi 30 hari, server-only; ditulis otomatis trigger
  `record_sync_tombstone()` (SECURITY DEFINER) saat `documents` /
  `vision_mission_items` dihapus keras. Retensi dibersihkan job terjadwal
  server-side, bukan aplikasi. Implementasi `syncPush`/`syncPull` +
  UI konflik adalah Gate 3.
