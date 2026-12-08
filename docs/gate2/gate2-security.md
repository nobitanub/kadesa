# Gate 2 — Keamanan & Privasi (A5)

**Peran:** A5 — Security / Privacy Engineer, Gate 2
**Tanggal:** 2026-12-08
**Ruang lingkup Gate 2:** foundation, auth, workspace, RLS, module registry, billing schema (manual).
**Bukan Gate 2:** MVP lengkap (Gate 3), deploy Vercel (Gate 6), Governance (pasca-MVP, opt-in).
**Status legal: LEGAL REVIEW BELUM SELESAI — produksi dilarang sebelum review selesai.**
Dokumen ini adalah persyaratan keamanan engineering, bukan nasihat hukum, bukan
persetujuan produksi, dan bukan klaim bahwa produksi aman diluncurkan.

## 0. Keputusan yang mengikat dokumen ini (dibaca dulu)

| # | Keputusan | Dampak keamanan |
|---|---|---|
| K-1 | Gate 1 DISETUJUI nobi 2026-12-08; 15 kontrol T-1–T-15 menjadi persyaratan Gate 2 yang mengikat | Checklist §1 adalah kewajiban, bukan saran |
| K-2 | Pembayaran MANUAL (G1-Q1 d): transfer + verifikasi manual, tanpa provider otomatis di MVP; webhook provider DITUNDA | Kontrol webhook (signature, replay, allowlist IP) tidak dibangun di Gate 2; diganti kontrol rekonsiliasi manual + dual-control (T-14) |
| K-3 | Data lokal TETAP + auto-sinkron ke Supabase (G1-R18, offline-first; Supabase sumber kebenaran) | T-11 ditulis ulang untuk model offline-first (§1.11): cache lokal wajib terautentikasi + workspace-scoped; larangan A5 Gate 1 atas penyimpanan lokal hanya berlaku sebagai pengganti auth/peran |
| K-4 | Supabase produksi = proyek "nobi Project" yang SUDAH ADA, org nobinubi (FREE), ref `bfwtjoznirrnkkpzunzo`, region Tokyo `ap-northeast-1` (Nano); jangan buat proyek baru, jangan pindah region | T-15 terjawab sebagian (§1.15): region sudah tetap; yang tersisa adalah disclosure + dampak hukum transfer data lintas negara (pertanyaan legal L-6, terbuka) |
| K-5 | Legal review BELUM dijawab nobi (minta penjelasan dulu) | 18 pertanyaan §6 tetap terbuka; retensi, hak subjek data, kontrak cicilan, dan fitur kontak warga tidak boleh difinalkan sepihak |
| K-6 | Repo produksi: org `nobitanub`, repo `nobitanub/kadesa` | CI keamanan (grep/lint §2–§3) hidup di repo ini |
| K-7 | Matriks peran Space BUKAN matriks produksi (G1-R05) | Matriks produksi = §3 dokumen ini (API_CONTRACT §3 + DATA_MODEL §6 + R-12-11 + T-1–T-4) |
| K-8 | `resident_contacts` TIDAK DIBUAT di Gate 2 (gated; G1-Q15 default nonaktif) | Tidak ada migrasi, RLS, UI, export, atau pencarian untuk tabel ini di Gate 2 |
| K-9 | `documents.visibility='public'` DITAHAN sampai S20 diputuskan (G1-R08) | Enum dipertahankan; RLS default `private`; tidak ada jalur baca publik di Gate 2 |

**Larangan yang tetap berlaku:** nol Pilkada / dukungan / voting / profiling /
microtargeting / Governance di MVP dan billing; nol auto-submit / auto-charge /
auto-convert karena hasil pemilu; nol penghapusan data sebagai efek samping
expiry/suspensi/deaktivasi; nol data nyata sebelum Gate 2 lolos (khususnya RLS).

**Aturan secret:** tidak ada secret/key/password di file mana pun di repo maupun
di dokumen ini. Service-role key dan secret lain hanya di secret store
server (Supabase/Vercel), tidak pernah di browser, log, atau PWA cache.

---

## 1. Checklist implementasi T-1–T-15

Status per kontrol: **TERPENUHI-DI-GATE-2** (dapat dipenuhi penuh di Gate 2),
**SEBAGIAN** (fondasi di Gate 2, sisa di Gate 3/4/5), atau **HUTANG**
(tidak dapat dipenuhi di Gate 2 — dicatat sebagai hutang + syarat gate berikut).
"Terpenuhi" di sini berarti *persyaratan tertulis + implementasi + tes*,
bukan klaim dari kode. Bukti lolos = tes hijau + probe, bukan diff.

### T-1 — Capability `Publish public content` terpisah — TERPENUHI-DI-GATE-2

- **Masalah (A5 Gate 1, M-1):** API_CONTRACT §3 hanya punya "Edit public
  profile"; padahal R-12-11 membedakan "tulis draf" vs "terbit". Tanpa
  capability terpisah, Editor bisa menerbitkan konten publik.
- **Yang harus ada di kode/migrasi/CI:**
  - `lib/capabilities.ts` (atau setara): capability baru `publish_public_content`
    (serta `publish_vision_mission` bila A7 memisahkan publikasi profil vs
    visi-misi — bila digabung, satu capability `publish_public_content`
    mencakup keduanya; keputusan di tangan A7, dicatat di API_CONTRACT §3).
  - Pemegang: **Owner, Admin saja**. Editor/Coordinator/Member/Auditor: tidak.
  - Guard di setiap aksi publikasi: `publishCandidateProfile`,
    `publishVisionMissionItem` (per butir dan per seksi) — cek capability
    SEBELUM validasi Zod dan SEBELUM tulis; tolak dengan `403` generik
    (tanpa detail otorisasi internal).
  - UI: tombol "Terbitkan" tidak ditampilkan bagi peran tanpa capability
    (penyembunyian UI hanya pelengkap; server tetap menolak).
  - RLS pelengkap: `candidate_profiles`/`vision_mission_items` — perubahan
    `publication_status`/`status` ke `published` hanya lolos bila membership
    aktif + peran Owner/Admin (policy `WITH CHECK` terpisah dari policy
    update draf; lihat §4).
- **Pemilik:** A7 (capability + guard aksi) + A4 (policy RLS) + A10 (tes negatif).
- **Verifikasi:** tes negatif — Editor memanggil `publishCandidateProfile`
  dan `publishVisionMissionItem` langsung (bypass UI) → ditolak; Editor tetap
  bisa `updateCandidateProfile` (draf) dan `upsertVisionMissionItem` (draf);
  Editor tidak bisa ubah `slug` dan tidak bisa `deleteVisionMissionItem`
  (R-12-11). Tes RLS: update `status='published'` sebagai Editor → ditolak DB.

### T-2 — Definisi operasional "limited" / "assigned" — TERPENUHI-DI-GATE-2

Definisi berikut mengikat dan menggantikan kata "limited"/"assigned" yang
kabur di API_CONTRACT §3. Bila A7 menemukan konflik dengan kebutuhan produk,
perubahan definisi wajib lewat ADR + persetujuan A0, bukan diam-diam di kode.

| Istilah | Definisi operasional (Gate 2) |
|---|---|
| **Member — tugas/agenda "assigned"** | Member hanya boleh: (a) membaca tugas/agenda yang `assignee_user_id`/`owner_user_id`-nya dirinya sendiri (selain data umum workspace yang memang bisa dibaca semua anggota, mis. daftar program); (b) mengubah **status** tugas yang ditugaskan kepadanya (`changeTaskStatus`, mengikuti mesin status server); (c) mencatat hasil agenda yang PIC-nya dirinya (`recordEventOutcome` bila ia PIC). Member TIDAK boleh: membuat/menghapus tugas atau agenda, mengubah judul/deskripsi/tenggat/PIC tugas orang lain, menugaskan (`assignTask`), atau mengubah program. |
| **Coordinator — dokumen "limited"** | Coordinator boleh mengelola dokumen **kategori Agenda/Notulen** yang **ia unggah sendiri** (`uploaded_by = dirinya`) + membaca dokumen `visibility='team'`. Tidak boleh: mengubah/menghapus dokumen orang lain, mengubah `visibility` ke `public`, atau mengelola dokumen kategori Identitas/Visi-misi/Program/Surat milik orang lain. |
| **Member — dokumen "limited"** | Member hanya boleh membaca dokumen `visibility='team'` + dokumen yang ditugaskan/dibagikan kepadanya secara eksplisit (bila mekanisme berbagi per-dokumen ada; bila belum ada di Gate 2, maka Member hanya baca `team`). Member TIDAK boleh upload, ubah, atau hapus dokumen. |
| **Coordinator — export "limited"** | Coordinator hanya boleh export **ringkasan agregat** (angka + grafik, tanpa baris per-orang, tanpa kontak, tanpa isi dokumen). Export baris-detail hanya Owner/Admin/Editor/Auditor (Auditor: baca + export, tanpa tulis). Member: tidak boleh export sama sekali. |
| **Auditor — "read"** | Read-only penuh di semua domain; boleh `getAuditLogs` + export laporan agregat/detail operasional (tanpa kontak warga — tidak ada di MVP; tanpa isi dokumen privat). Tidak boleh mutasi apa pun, termasuk `markNotificationRead` milik orang lain (hanya notifikasi sendiri). |

- **Yang harus ada di kode:** helper `can(role, capability, context)` dengan
  `context` berisi `assignee_user_id`/`owner_user_id`/`uploaded_by`/`category`;
  JANGAN helper boolean polos tanpa konteks. Setiap aksi dokumen/tugas/agenda/
  export memanggil helper ini dengan konteks baris yang diminta (baca baris
  dulu server-side, lalu cek konteks, lalu eksekusi).
- **Pemilik:** A7 (definisi → helper + guard) + A4 (RLS mencerminkan batasan
  yang sama sedapat mungkin; bila RLS tidak bisa mengekspresikan konteks
  baris, RLS tetap membatasi keanggotaan aktif dan guard server-side menjadi
  penegak utama — dicatat eksplisit per tabel di §4) + A10 (tes matriks).
- **Verifikasi:** matriks tes per peran × per aksi × konteks (milik sendiri vs
  milik orang lain, kategori dokumen, export agregat vs detail). Satu sel
  gagal = Gate 2 tidak lolos.

### T-3 — Capability billing eksplisit di matriks (default Owner) — SEBAGIAN

- **Yang harus ada di Gate 2 (skema + matriks, tanpa checkout):**
  - Capability baru di matriks (§3): `view_billing` (baca langganan/invoice/
    jadwal cicilan workspace sendiri) dan `manage_subscription` (ajukan
    pembelian/perpanjangan manual, ubah auto-renew) — **default: Owner saja**.
    Admin TIDAK otomatis mendapatkannya; pemberian ke Admin wajib eksplisit
    (keputusan nobi/A0, dicatat di API_CONTRACT §3) dan teraudit.
  - Skema billing 13 tabel (DATA_MODEL §8) diterapkan di Gate 2 dengan RLS
    (§4): customer (Owner workspace) baca data billing workspace-nya sendiri;
    anggota tim tanpa capability billing tidak bisa SELECT baris billing apa pun;
    `subscription_price_versions` + snapshot kontrak immutable bagi peran aplikasi.
  - **Pembayaran manual:** karena G1-Q1 dijawab MANUAL, Gate 2 merancang
    skema untuk alur manual: `subscription_payments` mencatat bukti transfer
    (referensi transfer, bukan kredensial bank; JANGAN simpan nomor rekening
    lengkap / PIN / kredensial bank), `subscription_audit_logs` mencatat
    setiap verifikasi manual. Webhook provider TIDAK dibangun (ditunda).
  - **Celah terbuka (wajib diputuskan A0 sebelum Gate 3):** siapa yang
    memverifikasi pembayaran manual — (a) operator platform (nobi sebagai
    pemilik produk) atau (b) Owner workspace sendiri? G1-Q1 (d) menulis
    "verifikasi manual oleh owner" tanpa menegaskan owner yang mana. Sampai
    diputuskan, Gate 2 TIDAK boleh mengimplementasikan aksi verifikasi
    pembayaran; hanya skema + RLS + audit trail-nya. Dicatat sebagai
    **hutang keputusan**, bukan hutang teknis.
- **Pemilik:** A7 (capability + aksi billing Gate 3) + A4 (skema + RLS billing)
  + A3 (batas bounded context billing) + A10 (tes visibilitas billing).
- **Verifikasi (Gate 2):** Member/Admin tanpa capability billing memanggil
  `getMySubscriptions`/`listInvoices` → ditolak; SELECT langsung tabel
  billing sebagai Member → 0 baris (RLS). **Hutang ke Gate 3:** aksi
  checkout manual, `POST /api/billing/reconcile`, dan seluruh matriks billing
  20 butir (QA_TEST_PLAN §5.2) — semuanya Gate 3, setelah T-14 + keputusan
  verifikator manual terjawab.

### T-4 — Capability aktivasi modul eksplisit (Owner saja) — TERPENUHI-DI-GATE-2

- **Yang harus ada:** capability `manage_modules` (aktivasi/suspend/arsip
  modul di `workspace_modules`, termasuk menampilkan Governance sebagai
  "tersedia/terkunci") — **Owner saja**. Admin/Editor/lainnya: tidak.
- **Penegakan berlapis:** (a) guard server-side di aksi modul (S21 kerangka);
  (b) RLS `workspace_modules`: UPDATE hanya Owner; (c) setiap perubahan
  tercatat di `module_audit_events` (actor, event_type, metadata allowlist);
  (d) Governance tetap dormant: tidak ada endpoint Governance di MVP; modul
  `governance` berstatus `available` (terkunci) sampai aktivasi pasca-MVP
  (opt-in eksplisit + verifikasi + kontrak terpisah — bukan Gate 2).
- **Default Gate 2:** `candidate` = `active` untuk workspace baru;
  `governance` = `available` (terkunci, tidak aktif).
- **Pemilik:** A7 + A4 + A3 (module registry).
- **Verifikasi:** Admin memanggil aktivasi modul → ditolak 403 + teraudit
  sebagai percobaan ditolak (bila kebijakan audit mencakup percobaan
  otorisasi gagal — lihat T-8); `workspace_modules` tidak bisa diubah Admin
  via SQL langsung (RLS).

### T-5 — MFA Owner/Admin + verifikasi email wajib — SEBAGIAN

- **Keputusan Gate 2 (mengikat):**
  - Verifikasi email **wajib** sebelum workspace menjadi aktif: pengguna yang
    belum verifikasi email tidak bisa `createWorkspace` dan tidak bisa
    menerima/menggunakan undangan sebagai anggota aktif. Ditegakkan
    server-side (cek `email_confirmed_at` dari Supabase Auth, bukan dari
    payload client).
  - MFA: **minimal TOTP, wajib untuk Owner dan Admin**. Member/Editor/
    Coordinator/Auditor: MFA dianjurkan, tidak wajib di MVP (keputusan ini
    boleh ditinjau ulang setelah legal review; bila legal review menuntut
    MFA untuk semua peran, keputusan ini diamendemen).
  - Kebijakan kata sandi: pakai kebijakan bawaan Supabase Auth (panjang
    minimum + breach check bila tersedia di proyek FREE); JANGAN buat sistem
    kata sandi sendiri. Reset password hanya via alur Supabase Auth (token
    sekali pakai, kedaluwarsa singkat, rate-limited — lihat T-8).
- **Hutang / batas yang harus dicatat jujur:** penegakan MFA di Supabase
  memakai Authenticator Assurance Level (AAL). Gate 2 wajib membuktikan di
  implementasi: (a) apakah AAL2 dapat ditegakkan per peran di proyek FREE
  ini; (b) bagaimana perilaku pengguna Owner/Admin yang belum enroll MFA
  (ditolak masuk workspace vs diizinkan dengan peringatan). **Bila AAL2
  tidak dapat ditegakkan di proyek ini, maka T-5 dicatat sebagai HUTANG ke
  Gate 3/4** dengan mitigasi sementara: verifikasi email wajib + sesi
  pendek (T-6) + alert login anomali (T-8). A3 wajib melaporkan hasil
  pembuktian ini sebelum Gate 2 dinyatakan lolos; A5 tidak mengklaim
  hasilnya di muka.
- **Pemilik:** A3 (desain auth + AAL) + A7 (guard AAL per aksi sensitif,
  mis. transfer ownership + `manage_modules` + billing) + A10 (tes MFA).
- **Verifikasi:** Owner tanpa MFA → ditolak/diminta enroll (sesuai hasil
  pembuktian); pengguna belum verifikasi email → `createWorkspace` ditolak;
  tes reset password (token kedaluwarsa + token sekali pakai).

### T-6 — Kebijakan sesi tertulis — TERPENUHI-DI-GATE-2 (keputusan) / SEBAGIAN (pembuktian pencabutan)

| Aturan | Nilai Gate 2 |
|---|---|
| Sesi | Cookie-based SSR (T-7); JWT akses berumur pendek mengikuti default Supabase Auth (1 jam) + refresh token berputar; JANGAN perpanjang sepihak tanpa alasan tertulis |
| Refresh | Refresh hanya bila membership masih `active` (cek server-side tiap refresh/tiap request sensitif); refresh gagal → logout |
| Membership `suspended` | **Segera tidak berlaku:** semua request berikutnya ditolak (guard server-side + RLS mensyaratkan membership aktif). Sesi yang sedang berjalan tidak boleh dibiarkan hidup hanya karena JWT belum kedaluwarsa — cek membership dilakukan server-side per request, bukan hanya saat login |
| Member dinonaktifkan / peran dicabut | Berlaku segera dengan mekanisme yang sama; tugas aktif anggota yang di-suspend WAJIB dialihkan dulu (`suspendMember` mensyaratkan alih tugas — API_CONTRACT §4) |
| "Revoke all sessions" (Owner) | Owner dapat mencabut semua sesi di workspace-nya (aksi server-side, teraudit). Implementasi memakai Auth Admin API Supabase; **A3 wajib membuktikan** API pencabutan tersedia di proyek ini. Bila tidak tersedia, mitigasi: suspend + re-issue tidak berlaku karena cek membership per request + JWT pendek 1 jam; kekurangan ini dicatat sebagai hutang Gate 3 dan diungkapkan ke A0 |
| Logout | Mencabut sesi server-side + menghapus draft lokal perangkat (T-11) + menghapus cache autentikasi; logout di satu perangkat tidak otomatis logout perangkat lain kecuali "revoke all sessions" |
| Ganti akun | Sama seperti logout (hapus draft/cache akun lama) sebelum sesi akun baru dibuat |

- **Pemilik:** A3 (kebijakan + implementasi sesi) + A7 (cek membership per
  request) + A10 (tes pencabutan).
- **Verifikasi:** tes — suspend member → request berikutnya dengan sesi lama
  ditolak; revoke-all → semua sesi lain ditolak; JWT kedaluwarsa → refresh
  ditolak bila membership tidak aktif.

### T-7 — Auth cookie-based SSR; larangan token di localStorage — TERPENUHI-DI-GATE-2

- **Keputusan mengikat:** autentikasi memakai **cookie-based SSR**
  (`@supabase/ssr` atau setara): cookie HTTP-only + `Secure` + `SameSite=Lax`
  (minimal; `Strict` bila tidak merusak alur undangan/reset via email —
  A3 membuktikan dan mencatat pilihannya). **DILARANG:** menyimpan token
  sesi/access/refresh di `localStorage`/`sessionStorage`/IndexedDB kustom,
  di mana pun di kode produksi.
- **Yang harus ada di kode/CI:** (a) tidak ada pemanggilan auth client
  berbasis `localStorage` (konfigurasi storage default Supabase JS client
  yang memakai localStorage WAJIB diganti cookie adapter); (b) grep CI
  menolak `localStorage.setItem`/`sessionStorage` yang menyimpan token
  (pola di §2); (c) CSRF: mutasi via Server Actions mengikuti proteksi
  bawaan Next.js App Router; Route Handler mutasi (bila ada) wajib
  verifikasi origin + token CSRF sesuai mekanisme yang dipilih A3 —
  A3 mencatat mekanisme yang dipakai, tidak boleh "nanti saja".
- **Pemilik:** A3 (implementasi SSR) + A10 (grep CI + tes).
- **Verifikasi:** grep CI hijau; inspeksi bundle: tidak ada token di
  `localStorage` setelah login (tes Playwright: login → cek storage kosong
  dari token); cookie berflag HttpOnly/Secure/SameSite (cek header respons).

### T-8 — Nilai rate limit per endpoint + audit login gagal + alert brute-force — SEBAGIAN

Nilai di bawah ini adalah **keputusan Gate 2** (angka konkret, bukan "secukupnya").
Angka ini konservatif untuk workspace kecil (tim inti) dan wajib ditinjau
ulang dari log Gate 5; perubahan angka wajib lewat ADR kecil + catatan, bukan
diam-diam.

| Endpoint / aksi | Batas | Jendela | Akibat pelampauan |
|---|---|---|---|
| Login (`signInWithPassword`) | 5 percobaan gagal / akun / IP | 15 menit | Kunci sementara akun+IP 15 menit; audit tiap kegagalan |
| Reset password | 3 permintaan / email | 1 jam | Tolak + audit |
| Terima undangan (`acceptInvitation`) | 5 percobaan token / IP | 15 menit | Kunci sementara + audit |
| Buat undangan (`inviteMember`) | 10 / workspace | 1 jam | Tolak + audit |
| Upload dokumen (`createDocumentUploadUrl`) | 20 / pengguna | 10 menit | Tolak + audit |
| Endpoint publik (bila ada; S20 DITUNDA, jadi belum ada) | 60 / IP | 1 menit | Tolak (429 generik) |
| Aksi tulis umum (Server Actions) | 120 / pengguna | 1 menit | Tolak (429 generik) — angka ini batas darurat anti-abuse, bukan kuota normal |
| `GET /api/health` | 60 / IP | 1 menit | Tolak (429); health TIDAK boleh membeberkan info internal |

- **Audit keamanan (wajib ditulis ke `audit_logs` atau log keamanan
  server-side terpisah — A4 memutuskan penempatannya, dengan syarat tidak
  bisa dibaca peran aplikasi yang tidak berhak):** login gagal (email yang
  dicoba — JANGAN simpan kata sandi yang dicoba), reset password diminta/
  berhasil/gagal, percobaan token undangan gagal, perubahan peran,
  pencabutan sesi, percobaan otorisasi gagal yang berulang, pelanggaran rate
  limit berulang.
- **Alert brute-force:** bila satu akun/IP mencapai 3× batas kunci dalam
  1 jam, atau pola menyebar ke banyak akun dari satu IP, sistem mencatat
  alert (tujuan alert: log + dashboard operator; pengiriman notifikasi
  eksternal menunggu keputusan A0 soal kanal — dicatat sebagai hutang
  Gate 4, bukan alasan menunda auditnya).
- **Pemilik:** A3 (mekanisme rate limit — Supabase Auth bawaan + middleware/
  edge sesuai arsitektur) + A7 (audit per aksi) + A10 (tes limit).
- **Verifikasi:** tes — 6× login gagal → kunci; token undangan salah 5× →
  kunci; audit login gagal tercatat tanpa kata sandi. **Hutang:** kanal
  alert eksternal (email/Slack/WhatsApp operator) belum diputuskan → Gate 4.

### T-9 — Kebijakan RLS tertulis per tabel + Storage + larangan SELECT `token_hash` + audit append-only — TERPENUHI-DI-GATE-2 (kebijakan) / SEBAGIAN (implementasi migrasi)

- Kebijakan tertulis per tabel ada di **§4 dokumen ini** (kriteria review)
  dan wajib diterjemahkan A4 menjadi SQL `CREATE POLICY` di migrasi Gate 2
  (satu migrasi memuat skema + RLS + policy sekaligus — ADR 0004; tidak ada
  migrasi skema tanpa RLS).
- **Aturan keras:**
  - RLS aktif di SEMUA tabel tenant (§4 daftar lengkap, termasuk 13 tabel
    billing); `modules` satu-satunya yang boleh dibaca publik.
  - `invitations.token_hash`: **tidak boleh di-SELECT oleh peran aplikasi
    mana pun** — hanya fungsi server-side (service-role, di server) yang
    boleh membandingkan hash. Policy: `REVOKE SELECT` efektif via policy
    yang tidak memberi SELECT pada kolom itu kepada `authenticated`
    (implementasi: policy SELECT `invitations` tanpa kolom token — A4
    memakai view/kolom terbatas atau `SECURITY DEFINER` function; cara
    teknis dicatat di migrasi).
  - `audit_logs` / `subscription_audit_logs` / `module_audit_events`:
    append-only — policy menolak UPDATE/DELETE untuk semua peran aplikasi;
    hanya INSERT (server-side) + SELECT terbatas (Owner/Admin/Auditor).
  - `task_status_history`: tulis server-only (INSERT via aksi server;
    peran aplikasi tidak boleh INSERT/UPDATE/DELETE langsung).
  - Storage: bucket privat; objek di prefix `workspace_id/...`; akses hanya
    via signed URL berumur pendek; policy Storage mencerminkan membership +
    capability; `documents.visibility` TIDAK sama dengan bucket publik —
    dokumen `public` pun lewat signed URL sampai S20 diputuskan (G1-R08).
- **Pemilik:** A4 (SQL policy + migrasi) + A3 (review arsitektur) + A10
  (tes RLS positif + negatif per tabel).
- **Verifikasi:** tes isolasi RLS per tabel (positif + negatif), kasus uji
  lintas-workspace, eskalasi peran, auditor read-only, dokumen `public`
  tidak bocor sebelum S20, service-role key tidak ada di bundle klien
  (§4.5). Satu tabel tanpa policy = Gate 2 tidak lolos.

### T-10 — Retensi audit log tertulis — SEBAGIAN (keputusan sementara, final menunggu legal)

- **Keputusan sementara Gate 2 (mengikat sampai legal review memutuskan
  lain):** `audit_logs`, `module_audit_events`, `subscription_audit_logs`,
  `subscription_events` disimpan **minimal 12 bulan** sejak dibuat
  (selaras usulan retensi arsip 12 bulan pasca-expiry, BILLING §9).
  **Dilarang menghapus** sebelum masa itu; penghapusan setelah masa itu
  hanya lewat proses tata kelola data yang teraudit (bukan aksi aplikasi
  biasa, bukan efek samping expiry/suspensi).
- **Yang harus dicatat jujur:** angka 12 bulan ini **belum final** — BILLING
  §9 sendiri menulis "subject to privacy/legal review". Legal review dapat
  mengubahnya (lebih lama karena kewajiban hukum, atau lebih pendek karena
  minimisasi data). Sampai legal review selesai, 12 bulan adalah nilai
  kerja, bukan janji hukum kepada pelanggan. Jangan tulis angka ini di UI/
  syarat layanan sebagai janji final.
- **Retensi data domain** (program/agenda/tugas/dokumen/notifikasi) mengikuti
  keputusan yang sama setelah legal review; sementara: data tidak dihapus
  sebagai efek samping expiry/suspensi (larangan keras); penghapusan
  workspace = workflow tata kelola data terpisah (G1-R09), bukan soft-delete.
- **Pemilik:** A4 (kolom/retensi di skema + job retensi bila ada — job
  retensi otomatis TIDAK dibangun di Gate 2; hanya kebijakan + larangan
  hapus) + A5 (keputusan sementara ini) + penasihat hukum (final).
- **Verifikasi:** policy RLS menolak DELETE audit log; tidak ada aksi
  aplikasi yang menghapus audit log; dokumen kebijakan retensi ini ada dan
  dirujuk di `SECURITY_PRIVACY.md` saat Gate 2 selesai. **Hutang ke
  pasca-legal-review:** angka final + alur penghapusan pasca-retensi +
  penghapusan dari backup.

### T-11 — Keputusan draft offline tertulis (model offline-first G1-R18) — TERPENUHI-DI-GATE-2 (keputusan) / SEBAGIAN (mesin sinkron)

A5 Gate 1 menulis T-11 dengan asumsi penyimpanan lokal ditolak; **G1-R18
mengubah asumsi itu**: penyimpanan lokal sebagai lapisan data offline-first
DITAHANKAN + auto-sinkron ke Supabase. Maka keputusan Gate 2 adalah:

| Aturan | Isi |
|---|---|
| Yang boleh offline | Draf **field berisiko rendah saja**: judul/deskripsi program, tugas, agenda, visi/misi (draf). Status sinkron + `synced_at` + antrean perubahan disimpan lokal sebagai metadata sinkron |
| Yang TIDAK boleh offline | Nama/kontak warga (tidak ada di MVP — dan tetap tidak boleh bila kelak ada); dokumen privat (isi file + metadata sensitif); data billing/invoice/pembayaran; token/sesi (T-7); `invitations.token_hash`; isi `audit_logs` |
| Isolasi perangkat | Cache lokal **per workspace + per pengguna**: kunci IndexedDB memakai `workspace_id` + `user_id` (hash, bukan token). Data workspace A tidak boleh terbaca saat pengguna membuka workspace B, dan tidak boleh terbaca setelah logout/ganti akun |
| Logout / ganti akun | **Hapus seluruh cache lokal workspace itu** (draf yang belum tersinkron: tawarkan sinkron dulu bila online; bila offline dan pengguna tetap logout, beri peringatan eksplisit bahwa draf belum tersinkron akan hilang — JANGAN hapus diam-diam tanpa peringatan, JANGAN pula membiarkannya untuk akun berikutnya) |
| Konflik | **Jangan timpa perubahan server diam-diam** (SECURITY_PRIVACY §5): bila server lebih baru, tampilkan status konflik + pilihan pengguna (pakai server / pakai lokal / gabung manual bila didukung). Resolusi konflik otomatis hanya untuk field yang aman (A3/A4 merancang aturannya; default: server menang + beri tahu pengguna) |
| Antrean sinkron | Antrean offline dieksekusi **hanya setelah autentikasi + membership aktif terverifikasi**; setiap item antrean membawa `workspace_id` dari sesi server (bukan dari payload lokal); item dengan workspace yang sudah tidak diikuti pengguna ditolak + dibuang dengan pemberitahuan |
| Cache HTTP | Semua fetch dokumen privat + API terautentikasi memakai `cache: 'no-store'`; service worker **mengecualikan** pola URL Storage bertanda tangan; billing tidak pernah masuk Cache Storage (aturan billing cache, PWA_SPEC) |
| Foto publik | Cache-first hanya bila URL berversi (hash); bila tidak, network-first; hanya foto dengan `publication_status='published'` yang boleh di-cache sebagai aset publik |
| Waktu sinkron | Tampilkan waktu sync terakhir + status konflik di UI (SECURITY_PRIVACY §5) |

- **Pemilik:** A3 (mesin sinkron + service worker + konflik) + A4 (penanda
  `synced_at`/status sinkron di skema bila diperlukan) + A10 (tes offline).
- **Verifikasi:** tes — logout menghapus cache; buka workspace B tidak
  menampilkan data workspace A dari cache; dokumen privat tidak ada di Cache
  Storage (PWA_SPEC §6); antrean offline dengan `workspace_id` palsu
  ditolak server. **Hutang ke Gate 4 (PWA/offline):** implementasi penuh
  mesin sinkron + uji perangkat nyata; Gate 2 wajib sudah punya **desain
  mesin sinkron tertulis** (arah naik/turun, resolusi konflik, antrean,
  penanda) — tanpa desain itu Gate 2 tidak lolos, meski implementasi
  penuhnya di Gate 4.

### T-12 — Banned-field list + lint migrasi — TERPENUHI-DI-GATE-2

- Daftar lengkap + aturan lint + grep CI ada di **`banned-fields.md`**
  (file pendamping dokumen ini). Ringkas: field yang dilarang di skema/kode
  mana pun — `political_preference`, `support_score`, `support_level`,
  `voting_intention`, `political_leaning`, `persuasion_score`,
  `psychographic_profile`, `segment_politik`, `religion`, `ethnicity`,
  `voter_*`, `nik`, `kk_number`, dan varian ejaannya — kecuali `religion`/
  `ethnicity` bila **diwajibkan hukum + legal review** (pengecualian hanya
  lewat ADR + legal review + keputusan nobi, bukan lewat PR biasa).
- **Yang harus ada di Gate 2:** (a) lint migrasi otomatis menolak migrasi
  yang menambah kolom dari daftar ini; (b) grep CI atas repo (SQL + TS +
  string UI) menolak pola terlarang; (c) code-review checklist "data
  pribadi & politik" untuk tiap PR yang menyentuh skema/export/laporan/
  pencarian (3 pertanyaan di `banned-fields.md` §4).
- **Pemilik:** A4 (lint migrasi) + A3 (CI) + A10 (grep CI + checklist review).
- **Verifikasi:** CI merah saat migrasi uji menambahkan `support_score`;
  grep CI hijau di repo bersih; `resident_contacts` tidak ada di migrasi
  Gate 2 (grep membuktikan).

### T-13 — Daftar kata terlarang formal + ambang agregasi + larangan ekspor kontak warga — TERPENUHI-DI-GATE-2 (daftar + larangan) / SEBAGIAN (ambang)

- **Daftar kata terlarang formal** ada di **`forbidden-words.txt`** (file
  pendamping) + §5 dokumen ini. Daftar ini wajib masuk **QA Test Plan**
  (bukan grep ad-hoc) dan dijalankan di CI (grep atas kode + string UI)
  serta oleh QA tiap rilis.
- **Ambang agregasi minimum (keputusan Gate 2):** laporan agregat
  menyembunyikan sel dengan jumlah **< 5** — tampilkan "data tidak cukup",
  bukan angka. Ambang 5 adalah nilai kerja dari A5 Gate 1 ("mis. < 5");
  bila A9/A0 menghendaki angka lain, perubahan wajib dicatat + alasan
  tertulis. Ambang ini berlaku untuk semua agregasi yang berpotensi
  mengidentifikasi individu (per dusun/program/kategori).
- **Larangan ekspor kontak warga:** export standar **tidak pernah**
  menyertakan `resident_contacts` (tidak ada di MVP; larangan berlaku
  sejak sekarang untuk bila fitur itu kelak ada). Ekspor khusus butuh peran
  bernama + audit + tujuan tertulis — dan tetap butuh legal review dulu.
- **Teks bebas pengguna (L-3):** pengguna bisa menulis opini politik di
  catatan (`outcome_notes`, `biography`, dokumen). Sistem **tidak
  menyensor** catatan pribadi pengguna, tetapi: (a) tidak pernah menghitung/
  mengagregasi/menampilkan inferensi dari teks itu; (b) tampilkan pengingat
  singkat di field catatan hasil/agenda agar tidak mencatat opini politik/
  dukungan individu warga; (c) pencarian tidak boleh menampilkan kontak
  warga ke peran yang tidak berhak (bila fitur itu ada).
- **Pemilik:** A5 (daftar) + A9/A10 (masuk QA Test Plan + CI) + A7 (ambang
  agregasi di `getOperationalSummary`/`exportOperationalReport` + pengingat
  UI teks bebas).
- **Verifikasi:** grep CI atas daftar §5 hijau; tes agregasi: sel berisi 1–4
  → "data tidak cukup"; tes export: tidak ada kolom kontak warga.
  **Hutang:** tidak ada — kecuali bila A9 memutuskan ambang berbeda, maka
  keputusan itu dicatat di sini sebagai amandemen.

### T-14 — Dual-control tertulis untuk rekonsiliasi billing manual — SEBAGIAN

- **Keputusan Gate 2 (mengikat, untuk pembayaran MANUAL):**
  - Rekonsiliasi manual (mencatat/memverifikasi pembayaran transfer) hanya
    boleh dilakukan oleh **peran admin platform** (bukan peran workspace —
    Owner/Admin/Editor workspace tidak bisa memverifikasi pembayarannya
    sendiri), melalui alur server-side yang teraudit.
  - **Dual-control:** penyesuaian di atas ambang **Rp1.000.000** (satu
    pembayaran, atau kumulatif satu langganan dalam satu tindakan) wajib
    disetujui **pihak kedua** (admin platform kedua) sebelum berlaku;
    di bawah ambang, satu admin + audit trail lengkap sudah cukup. Ambang
    ini nilai kerja Gate 2; legal review / nobi dapat mengubahnya.
  - Setiap rekonsiliasi mencatat: siapa memverifikasi, siapa menyetujui
    (bila dual-control), bukti transfer (referensi, bukan kredensial bank),
    invoice yang dicocokkan (ID, jumlah, mata uang, status), dan cap waktu —
    ke `subscription_audit_logs` (append-only).
  - Penolakan mismatch: jumlah/mata uang/invoice tidak cocok → ditolak +
    diaudit; tidak ada perubahan status langganan dari rekonsiliasi yang
    ditolak.
  - Sengketa/chargeback/dispute: masuk legal review (belum ada kebijakan —
    lihat pertanyaan legal L-14); Gate 2 tidak mengarang kebijakannya.
- **Hutang ke Gate 3:** aksi `POST /api/billing/reconcile` + UI
  rekonsiliasi + alur persetujuan kedua belum dibangun di Gate 2 (Gate 2
  hanya skema + kebijakan ini). Webhook provider tetap DITUNDA (G1-Q1 d).
- **Pemilik:** A4 (skema audit billing) + A7 (aksi reconcile Gate 3) + A3
  (batas peran platform vs workspace) + nobi (menunjuk siapa admin platform
  kedua — pertanyaan untuk A0, lihat §6.2).
- **Verifikasi (Gate 2):** skema `subscription_audit_logs` ada + RLS
  append-only; tidak ada aksi reconcile di API Gate 2 (grep membuktikan —
  bila ada, itu pelanggaran ruang lingkup). **Verifikasi penuh di Gate 3.**

### T-15 — Keputusan region / residensi data — TERPENUHI-DI-GATE-2 (keputusan) / TERBUKA (dampak hukum)

- **Keputusan (sudah tetap, tidak diubah):** Supabase produksi memakai
  proyek yang sudah ada — region **Tokyo `ap-northeast-1`**, org nobinubi
  (FREE, Nano), ref `bfwtjoznirrnkkpzunzo`. Bukan Singapore seperti rencana
  awal; nobi menerima apa adanya 2026-12-08. **Jangan buat proyek baru,
  jangan pindah region** tanpa keputusan nobi + pertimbangan legal.
- **Yang wajib dilakukan di Gate 2:** (a) disclosure ke pelanggan di mana
  data disimpan (region Tokyo, operator Supabase sebagai sub-prosesor) —
  teks disclosure ditulis setelah legal review (draf di Gate 2, final
  setelah review); (b) tidak ada replikasi/transfer data tambahan ke region
  lain tanpa keputusan; (c) backup Supabase mengikuti region proyek (FREE
  tier: backup harian terbatas — A3 mencatat batasan ini dan tidak
  menjanjikan RPO/RTO di luar kemampuan paket FREE; peningkatan paket
  adalah keputusan nobi).
- **Yang tetap terbuka:** apakah penyimpanan di Tokyo memerlukan langkah
  tambahan menurut UU PDP (transfer data lintas negara) — pertanyaan legal
  L-6 (§6). A5 tidak menjawabnya sepihak.
- **Pemilik:** A3 (konfigurasi + disclosure teknis) + penasihat hukum (L-6).
- **Verifikasi:** konfigurasi proyek tercatat (region Tokyo); tidak ada
  proyek Supabase kedua yang dibuat untuk produksi; draf disclosure ada.

### Ringkasan status T-1–T-15

| ID | Status Gate 2 | Catatan |
|---|---|---|
| T-1 Publish terpisah | TERPENUHI-DI-GATE-2 | — |
| T-2 limited/assigned | TERPENUHI-DI-GATE-2 | Definisi mengikat §1; perubahan via ADR |
| T-3 Capability billing | SEBAGIAN | Skema + matriks di Gate 2; checkout/reconcile + keputusan verifikator manual = Gate 3 |
| T-4 Aktivasi modul | TERPENUHI-DI-GATE-2 | Governance tetap terkunci |
| T-5 MFA + verifikasi email | SEBAGIAN | Verifikasi email mengikat; MFA wajib Owner/Admin, pembuktian AAL oleh A3 — bila AAL tak dapat ditegakkan, jadi HUTANG Gate 3/4 |
| T-6 Kebijakan sesi | TERPENUHI (keputusan) / SEBAGIAN (pembuktian revoke-all) | Pembuktian API pencabutan oleh A3 |
| T-7 Cookie-based SSR | TERPENUHI-DI-GATE-2 | — |
| T-8 Rate limit + audit login | SEBAGIAN | Angka + audit di Gate 2; kanal alert eksternal = Gate 4 |
| T-9 RLS tertulis per tabel | TERPENUHI (kebijakan) / SEBAGIAN (SQL migrasi) | SQL oleh A4 di migrasi Gate 2 |
| T-10 Retensi audit log | SEBAGIAN | 12 bulan nilai kerja; final menunggu legal review |
| T-11 Draft offline | TERPENUHI (keputusan) / SEBAGIAN (mesin sinkron) | Desain mesin sinkron wajib di Gate 2; implementasi penuh Gate 4 |
| T-12 Banned-field list | TERPENUHI-DI-GATE-2 | Lihat `banned-fields.md` |
| T-13 Kata terlarang + agregasi | TERPENUHI (daftar + larangan) / SEBAGIAN (ambang) | Ambang 5 nilai kerja; lihat `forbidden-words.txt` |
| T-14 Dual-control billing manual | SEBAGIAN | Kebijakan di Gate 2; aksi + UI di Gate 3 |
| T-15 Region data | TERPENUHI (keputusan) / TERBUKA (hukum) | Region Tokyo tetap; L-6 terbuka |

**Tidak ada kontrol T-1–T-15 yang diam-diam dinyatakan selesai tanpa bukti.**
Yang berstatus SEBAGIAN/TERBUKA di atas adalah hutang tercatat, bukan
kegagalan — masing-masing punya pemilik dan gate penutup.

---

## 2. Banned-field list (ringkas — lengkap di `banned-fields.md`)

Dilarang di **skema, migrasi, kode, API, export, dan string UI** mana pun:

`political_preference` · `support_score` · `support_level` ·
`voting_intention` · `political_leaning` · `persuasion_score` ·
`psychographic_profile` · `segment_politik` · `religion` · `ethnicity` ·
`voter_id` / `voter_status` / `voter_list` · `nik` · `kk_number` ·
`political_opinion` · `campaign_segment` · `turnout_likelihood` ·
`dukungan` (sebagai field/skor) — beserta varian ejaan (camelCase,
PascalCase, dengan/tanpa underscore, bahasa Indonesia/Inggris).

**Pengecualian:** hanya `religion`/`ethnicity` bila **diwajibkan hukum** —
dan itu pun hanya lewat ADR + legal review selesai + keputusan nobi.
Tidak ada pengecualian untuk skor/dukungan/preferensi politik dalam
kondisi apa pun di MVP.

**Penegakan:** (1) lint migrasi — migrasi yang menambah kolom dari daftar
ditolak otomatis; (2) grep CI — pola di `banned-fields.md` §3 dijalankan
tiap PR dan tiap rilis; (3) checklist review PR untuk perubahan
skema/export/laporan/pencarian; (4) gate aktivasi `resident_contacts` —
tabel tidak dibuat di Gate 2; aktivasi kelak butuh legal review selesai +
ADR + keputusan nobi + RLS paling ketat + audit per akses + retensi +
alur penghapusan.

---

## 3. Matriks peran produksi (G1-R05)

Matriks ini **menggantikan** matriks Space. Sumber: API_CONTRACT §3 +
DATA_MODEL §6 + R-12-11 + T-1–T-4. Enam peran: Owner, Admin, Editor,
Coordinator, Member, Auditor. `✓` = diizinkan; `–` = tidak; kata lain =
syarat di T-2.

| Capability | Owner | Admin | Editor | Coordinator | Member | Auditor |
|---|---:|---:|---:|---:|---:|---:|
| View dashboard | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Manage workspace (pengaturan) | ✓ | ✓ | – | – | – | – |
| Transfer ownership | ✓ | – | – | – | – | – |
| Manage members (undang/ubah peran/suspend) | ✓ | ✓ | – | – | – | – |
| Memberi peran Owner | – (hanya via transfer ownership) | – | – | – | – | – |
| Edit public profile — **draf** | ✓ | ✓ | ✓ | – | – | – |
| **Publish public content** (profil, visi, misi) — T-1 | ✓ | ✓ | – | – | – | – |
| Ubah slug publik | ✓ | ✓ | – | – | – | – |
| Hapus misi (guard: minimal 1 misi tersisa) | ✓ | ✓ | – | – | – | – |
| Manage programs | ✓ | ✓ | ✓ | ✓ | – | – |
| Manage agenda | ✓ | ✓ | ✓ | ✓ | assigned (T-2) | read |
| Manage tasks | ✓ | ✓ | ✓ | ✓ | assigned (T-2) | read |
| Manage documents | ✓ | ✓ | ✓ | limited (T-2) | limited (T-2) | read |
| View audit logs | ✓ | ✓ | – | – | – | ✓ |
| Export reports | ✓ | ✓ | ✓ | limited-agregat (T-2) | – | ✓ |
| **View billing** — T-3 | ✓ | hanya bila diberi eksplisit | – | – | – | – |
| **Manage subscription** — T-3 | ✓ | – | – | – | – | – |
| **Manage modules / aktivasi modul** — T-4 | ✓ | – | – | – | – | – |
| Ubah status tugas yang ditugaskan ke diri sendiri | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| Baca notifikasi sendiri / tandai dibaca | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

**Aturan pengikat matriks ini:**

1. **Server-side, bukan UI.** Tombol di luar hak tidak ditampilkan (pelengkap);
   server tetap menolak (guard capability + RLS). Satu aksi tanpa guard =
   temuan keamanan.
2. **Urutan penegakan per operasi** (API_CONTRACT §1): resolve user dari sesi
   → resolve membership aktif server-side → cek capability (dengan konteks
   baris, T-2) → validasi Zod → eksekusi tenant-scoped (`workspace_id` dari
   sesi/keanggotaan, tidak pernah dari payload) → tulis audit bila
   disyaratkan → `ActionResult<T>`.
3. **Owner protected:** Owner tidak dapat dihapus/dinonaktifkan; peran Owner
   tidak dapat diberikan lewat invite/ubah-peran biasa; pengalihan hanya via
   `transferWorkspaceOwnership` (Owner saja + konfirmasi + audit).
4. **`suspendMember` wajib alih tugas aktif** sebelum suspend berlaku.
5. **Tidak ada hard delete** tugas/agenda/program (G1-R12): hapus =
   `cancelEvent` / `archiveProgram` / `changeTaskStatus(→cancelled)` + mesin
   status server-side. Hard delete hanya `deleteDocument` dan
   `deleteVisionMissionItem` (guard minimal 1 misi).
6. **Auditor read-only penuh** — termasuk tidak boleh mengubah notifikasi
   orang lain, tidak boleh export kontak warga (tidak ada di MVP), dan tidak
   boleh melihat isi dokumen privat lewat audit log (metadata audit
   allowlist saja).

### 3.1 Celah / selisih yang ditemukan A5 saat verifikasi terhadap desain A7

| # | Celah / selisih | Status |
|---|---|---|
| C-1 | **API_CONTRACT §3 vs R-12-11 (Editor):** §3 memberi Editor "Edit public profile" ✓ tanpa membedakan draf vs terbit; R-12-11 melarang Editor terbit/hapus misi/ubah slug. **Diselesaikan di matriks ini** dengan memecah capability menjadi "Edit draf" vs "Publish" vs "Ubah slug" vs "Hapus misi". A7 wajib memperbarui API_CONTRACT §3 agar tidak lagi menulis "Edit public profile" sebagai satu baris kabur. | Diselesaikan di Gate 2 (dokumen ini); A7 memperbarui kontrak |
| C-2 | **"Manage workspace" (Admin ✓) vs transfer/hapus workspace (Owner saja):** §3 tidak memisahkan. **Diselesaikan di matriks ini** — baris "Transfer ownership" terpisah; penghapusan workspace bukan aksi aplikasi (G1-R09, workflow tata kelola terpisah). | Diselesaikan di Gate 2 |
| C-3 | **Siapa memverifikasi pembayaran manual** (T-3): tidak ditentukan di dokumen mana pun. Bukan celah matriks peran workspace, melainkan celah **peran platform vs workspace**. Sampai diputuskan, tidak ada aksi verifikasi pembayaran di Gate 2. | **TERBUKA — pertanyaan untuk A0/nobi (§6.2)** |
| C-4 | **"Manage members" untuk Admin:** apakah Admin boleh suspend Admin lain / mengubah peran Admin lain? Dokumen tidak mengatur. Keputusan Gate 2: Admin boleh mengelola Member/Editor/Coordinator; **mengubah peran atau suspend sesama Admin hanya boleh dilakukan Owner**. Bila A7/A0 menghendaki lain, dicatat sebagai amandemen. | Diselesaikan di Gate 2 (keputusan ini); A7 mencatat di kontrak |
| C-5 | **Notifikasi lintas peran:** tidak ada capability notifikasi di §3. Keputusan Gate 2: setiap peran hanya membaca/menandai notifikasi **miliknya sendiri** (`recipient_user_id = dirinya`); tidak ada peran yang boleh membaca notifikasi orang lain. | Diselesaikan di Gate 2 |
| C-6 | **Aksi `updateWorkspaceSettings` vs `notification_prefs` (G1-R07):** preferensi notifikasi workspace (`workspaces.notification_prefs` jsonb allowlist) hanya boleh diubah Owner/Admin; nilai di luar allowlist ditolak Zod. | Diselesaikan di Gate 2 |
| C-7 | **Pembuktian MFA/AAL (T-5) dan revoke-all (T-6):** belum dapat diverifikasi dari dokumen — butuh pembuktian implementasi A3 di proyek FREE ini. Bukan celah desain, melainkan **celah bukti** yang menutup Gate 2 bila tidak dilaporkan A3. | **TERBUKA — pembuktian A3** |

---

## 4. RLS review — kriteria review untuk migrasi A4

Kriteria ini dipakai A5 (dan reviewer) untuk menerima atau menolak tiap
migrasi Gate 2. **Satu kriteria gagal = migrasi ditolak.**

### 4.1 Prinsip umum

1. **Satu migrasi = skema + RLS + policy.** Tidak ada migrasi skema tanpa
   RLS (ADR 0004). Migrasi yang menambah tabel tanpa `ENABLE ROW LEVEL
   SECURITY` + policy ditolak otomatis.
2. **Defense-in-depth:** RLS adalah lapis kedua; otorisasi server-side
   (guard capability, §3) tetap wajib. RLS tidak boleh dijadikan alasan
   menghilangkan guard server-side, dan sebaliknya.
3. **Tidak ada kepercayaan pada client:** `workspace_id`, role, `actor_id`,
   owner, harga, status langganan — semuanya di-resolve server-side dari
   sesi/keanggotaan. Policy RLS memakai `auth.uid()` + membership server,
   bukan nilai dari payload.
4. **Default tolak:** bila tidak ada policy yang mengizinkan, akses
   ditolak. Tidak ada policy "izinkan semua" (`USING (true)`) untuk tabel
   tenant — kecuali `modules` (katalog platform, baca publik) yang
   ditegaskan eksplisit.
5. **Service-role key tidak pernah ke browser:** tidak ada di bundle klien,
   env client (`NEXT_PUBLIC_*`), log, atau PWA cache. Service-role hanya
   dipakai server-side (Route Handler/Server Action tertentu, mis. fungsi
   pembanding `token_hash` dan operasi admin platform). Setiap pemakaian
   service-role dicatat di kode (komentar: alasan + file) dan di-review.
6. **Tes menyertai migrasi:** tiap migrasi tabel tenant menyertakan (atau
   dirujuk oleh) tes RLS positif + negatif (lihat §4.5).

### 4.2 Policy per tabel (ringkas — SQL oleh A4)

| Tabel | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `modules` | Publik (baca) | Server-only (tulis) |
| `workspace_modules` | Anggota aktif | UPDATE: Owner saja; INSERT/DELETE: server-only |
| `module_audit_events` | Anggota aktif | Server-only tulis (INSERT); tanpa UPDATE/DELETE |
| `profiles` | Diri sendiri + anggota workspace yang sama | Diri sendiri (UPDATE profil sendiri); INSERT server-side saat signup |
| `workspaces` | Anggota aktif | UPDATE: Owner/Admin (kecuali transfer — Owner saja); DELETE: tidak ada (G1-R09) |
| `memberships` | Anggota aktif (baca) | Owner/Admin ubah (dengan batas C-4); Owner tidak dapat dihapus/dinonaktifkan; INSERT via undangan server-side |
| `invitations` | Owner/Admin | Server-side; **`token_hash` tidak boleh di-SELECT peran aplikasi** (lihat §4.3) |
| `candidate_profiles` | Anggota aktif; publik hanya bila `published` DAN S20 ada (S20 ditunda → belum ada baca publik) | Tulis draf: Owner/Admin/Editor; `publication_status → published` + `slug`: Owner/Admin saja (T-1) |
| `vision_mission_items` | Anggota aktif; publik hanya bila `published` DAN S20 ada | Draf: Owner/Admin/Editor; publish/hapus: Owner/Admin saja (T-1, R-12-11) |
| `programs` / `events` / `tasks` | Anggota aktif | Tulis sesuai matriks §3 (Member: hanya yang ditugaskan — guard server-side; RLS membatasi keanggotaan) |
| `task_status_history` | Anggota aktif (baca) | Server-only tulis |
| `documents` | Mengikuti `visibility`: `private` → uploader + Owner/Admin; `team` → anggota aktif; `public` → ditahan sampai S20 (diperlakukan sebagai `team` sampai ada keputusan) | Upload/ubah/hapus sesuai matriks §3 (Coordinator/Member limited, T-2) |
| `audit_logs` | Owner/Admin/Auditor | Server-only INSERT; **tanpa UPDATE/DELETE** (append-only) |
| `notifications` | Penerima sendiri saja | UPDATE `read_at`: penerima sendiri; INSERT server-side |
| `subscription_plans` | Katalog boleh dibaca publik (harga katalog) | Tulis: admin platform server-only |
| `subscription_price_versions` | Baca: Owner workspace / admin platform (untuk checkout & riwayat) | Server-only; immutable bagi peran aplikasi |
| `subscriptions` / `subscription_invoices` / `subscription_installments` / `subscription_payments` / `subscription_renewal_consents` / `subscription_events` / `module_entitlements` / `subscription_refunds` / `subscription_addons` | Owner workspace yang bersangkutan (capability `view_billing`, T-3) + admin platform server-side | Server-side / admin platform; snapshot kontrak immutable bagi peran aplikasi |
| `payment_webhook_events` | Admin platform server-side saja | Server-only (webhook DITUNDA di MVP manual — tabel boleh dibuat di Gate 2, tetapi tidak ada route webhook yang menulisnya sampai provider dipilih) |
| `subscription_audit_logs` | Owner workspace (baca riwayatnya) + admin platform | Server-only INSERT; tanpa UPDATE/DELETE |
| `resident_contacts` | **TIDAK DIBUAT di Gate 2** | — (gate aktivasi §2) |

### 4.3 Aturan khusus

- **`invitations.token_hash`:** tidak ada policy SELECT yang memberi
  peran aplikasi (`authenticated`) akses ke kolom ini. Implementasi A4:
  pisahkan baca undangan (kolom non-token) dari verifikasi token
  (fungsi `SECURITY DEFINER` server-side yang membandingkan hash, tanpa
  mengembalikan hash). Tes: SELECT `token_hash` sebagai anggota → ditolak/
  kosong.
- **Append-only:** policy `audit_logs`, `subscription_audit_logs`,
  `module_audit_events` menolak UPDATE/DELETE untuk semua peran aplikasi;
  `subscription_events` dan `task_status_history` sama. Hash-chain /
  tamper-evidence adalah hardening pasca-MVP, bukan syarat Gate 2.
- **`is_seed`:** kolom ada di `programs/events/tasks/documents`
  (G1-R15); **tidak ada baris seed di produksi**. Backfill berbasis
  pencocokan judul dilarang; backfill hanya isi field kosong, di-scope
  baris `is_seed` atau kondisi eksplisit, dicatat di audit.
- **Soft-delete:** `deleted_at` hanya untuk baris domain (G1-R09);
  penghapusan workspace bukan soft-delete.

### 4.4 Storage policies

- Bucket privat (bukan publik). Objek di prefix `workspace_id/...`.
- Akses hanya via **signed URL berumur pendek** (durasi diputuskan A3/A4,
  diusulkan ≤ 1 jam untuk baca dokumen; upload URL ≤ 15 menit — bila A3
  memilih angka lain, dicatat + alasan).
- Policy Storage mencerminkan membership aktif + capability dokumen (T-2):
  `private` → uploader + Owner/Admin; `team` → anggota aktif.
- Alur upload 3 langkah (`createDocumentUploadUrl` → upload client ke
  Storage → `completeDocumentUpload` verifikasi objek + MIME/signature +
  `size_bytes`) — tanpa URL publik langsung.
- Allowlist MIME + ukuran maks ditegakkan server-side di langkah 1 dan
  diverifikasi di langkah 3 (cek signature file bila praktis).
  **Pemindaian malware:** belum diputuskan — A3/A0 memutuskan di Gate 2
  apakah dipakai (dan apa layanannya) atau dicatat sebagai hutang Gate 4
  dengan alasan tertulis. Tidak boleh dibiarkan "nanti saja" tanpa pemilik.
- `photo_path` (G1-R03): kolom dipertahankan nullable, **tanpa UI upload
  di MVP** — tidak ada jalur upload foto profil di Gate 2.

### 4.5 Daftar periksa review migrasi (checklist A5 untuk tiap migrasi A4)

- [ ] RLS diaktifkan (`ENABLE ROW LEVEL SECURITY`) di semua tabel baru.
- [ ] Setiap tabel punya policy SELECT + INSERT + UPDATE + DELETE eksplisit
      (atau alasan tertulis bila salah satunya sengaja tanpa policy = tolak).
- [ ] Tidak ada `USING (true)` / `WITH CHECK (true)` di tabel tenant.
- [ ] `token_hash` tidak bisa di-SELECT peran aplikasi (tes negatif ada).
- [ ] Audit log append-only (tes UPDATE/DELETE ditolak).
- [ ] Tidak ada kolom dari banned-field list (§2) — lint migrasi hijau.
- [ ] Tidak ada kata dari `forbidden-words.txt` di nama tabel/kolom/komentar
      migrasi.
- [ ] `workspace_id` ada di semua tabel tenant + FK + index yang relevan.
- [ ] Migrasi tidak membuat `resident_contacts` dan tidak mengaktifkan
      fitur gated apa pun.
- [ ] Storage policies menyertai migrasi dokumen (bila ada perubahan Storage).
- [ ] Tes RLS positif + negatif menyertai / dirujuk migrasi.
- [ ] Tidak ada secret/key di migrasi, komentar, atau seed.
- [ ] Seed hanya sintetis + `is_seed=true` + dev/staging saja; produksi
      mulai kosong.

### 4.6 Kasus uji RLS wajib (Gate 2/5 — pemilik A10)

1. Lintas-workspace: pengguna workspace A SELECT/UPDATE/DELETE baris
   workspace B → 0 baris / ditolak.
2. Eskalasi peran: Member memanggil aksi Admin/Owner (langsung, bypass UI)
   → ditolak; UPDATE `memberships.role` ke `owner` via aksi biasa → ditolak.
3. Auditor read-only: semua mutasi sebagai Auditor → ditolak; Auditor tetap
   bisa baca + export.
4. Dokumen `public` tidak bocor sebelum S20 (diperlakukan sebagai `team`).
5. Service-role key tidak ada di bundle klien (grep bundle + inspeksi env
   client).
6. `token_hash` tidak terbaca peran aplikasi.
7. Audit log tidak bisa diubah/dihapus peran aplikasi.
8. Tampering ID: `workspace_id` palsu di payload → ditolak / diabaikan
   (server memakai `workspace_id` dari sesi).
9. Member di luar tugasnya: ubah tugas orang lain → ditolak (guard + RLS).
10. Billing: Member/Admin tanpa capability billing → 0 baris tabel billing.

---

## 5. Daftar kata terlarang (formal — untuk QA Test Plan + grep CI)

Lengkap di **`forbidden-words.txt`**. Ringkasan kategori:

| Kategori | Contoh pola (bukan daftar lengkap) | Tindakan CI |
|---|---|---|
| Skor/dukungan politik | `dukungan`, `skor dukungan`, `pantau dukungan`, `target dukungan`, `dukung sekarang`, `persen dukungan`, `dukungan warga` | HARD FAIL |
| Voting/pemilu | `voting`, `pilkada`, `kpu`, `bupati` (di luar konteks sah), `pemungutan suara`, `penghitungan suara`, `kotak suara` | HARD FAIL (kecuali konteks sah yang dicatat — lihat catatan) |
| Profiling/microtargeting | `profiling`, `microtargeting`, `preferensi politik`, `inferensi politik`, `skor persuasi`, `propaganda`, `psikografis` | HARD FAIL |
| Klaim resmi | `terverifikasi` (untuk data demo/contoh), klaim data resmi pemerintah | HARD FAIL |
| Billing di dashboard operasional | harga/paket ditampilkan di dashboard operasional (bukan di halaman billing) | REVIEW (HARD FAIL bila di UI operasional) |

**Catatan konteks sah (pengecualian sempit, harus dicatat):**

- Kata `harga` pernah muncul sebagai judul tugas seed lama ("Minta penawaran
  harga paving blok") — itu bukan UI harga/billing dan dikecualikan di Gate 1
  (R-18). Di produksi, judul tugas buatan pengguna bukan pelanggaran; yang
  dilarang adalah UI/sistem yang menampilkan harga/billing di dashboard
  operasional.
- Kata `bupati`/`pilkada`/`KPU` hanya boleh muncul di **dokumen legal /
  syarat layanan / teks penafian** yang disetujui legal review (mis. penafian
  "bukan sistem resmi"), bukan di UI operasional, label, atau agregasi.
  Setiap kemunculan di luar dokumen legal wajib ditinjau manual.
- Kata `dukungan` dalam frasa non-politik yang sah (mis. "dukungan teknis" /
  "saluran dukungan pelanggan" di halaman bantuan) — bila dipakai, wajib
  dicatat di daftar pengecualian QA Test Plan dengan alasan; bila ragu,
  pakai kata lain ("bantuan teknis").

**Aturan grep CI:** jalankan atas repo (kode + string UI + migrasi + seed)
tiap PR dan tiap rilis. Satu hit HARD FAIL = CI merah. Daftar pengecualian
hanya boleh ditambah lewat PR yang di-review A5/A10, dengan alasan tertulis.

---

## 6. Pertanyaan legal yang tetap terbuka (18 pertanyaan A5 §5.2 — diteruskan tanpa dijawab)

> A5 adalah engineer keamanan, bukan penasihat hukum. Daftar ini BUKAN
> nasihat hukum. Tidak satu pun pertanyaan di bawah ini dijawab sepihak di
> dokumen ini. Legal review UU PDP 27/2022 + aturan pemilu **belum ada** dan
> tetap menjadi blocker sebelum produksi.

### A. UU PDP 27/2022 — peran & dasar hukum

1. **L-1.** Siapa Pengendali Data Pribadi dan siapa Prosesor dalam arsitektur
   ini — pelanggan (calon/kades sebagai pemilik workspace), operator platform
   (pengembang Kadesa), atau Supabase sebagai sub-prosesor? (Menentukan siapa
   yang bertanggung jawab atas apa.)
2. **L-2.** Apa dasar pemrosesan yang dipakai untuk tiap jenis data
   (persetujuan, kontrak, kewajiban hukum, kepentingan sah)? Apakah consent
   flow saat ini (checkbox tidak dicentang dulu — BILLING §8) sudah memadai,
   dan bukti consent apa yang harus disimpan?
3. **L-3.** Apakah data tim inti (nama, peran, kontak) dan data warga (bila
   fitur kontak warga kelak ada) memerlukan persetujuan eksplisit terpisah?
   Bagaimana pencabutan persetujuan ditangani secara teknis?
4. **L-4.** Bagaimana hak subjek data dipenuhi: akses, koreksi, penghapusan,
   portabilitas, penarikan persetujuan? Berapa tenggat pemenuhannya dan
   bagaimana alur teknisnya (termasuk backup — BILLING §9 sudah mengingatkan
   jangan janjikan penghapusan segera dari backup; perlu kepastian
   prosedurnya)?
5. **L-5.** Berapa masa retensi tiap jenis data? (Usulan 12 bulan pasca-expiry
   di BILLING §9 masih "subject to privacy/legal review" — perlu diputuskan
   + diungkapkan ke pelanggan.)
6. **L-6.** Di mana data disimpan (region Supabase)? Apakah ada transfer data
   lintas negara, dan apakah itu memerlukan langkah tambahan? (Region sudah
   tetap: Tokyo `ap-northeast-1` — lihat T-15.)
7. **L-7.** Apa kewajiban pemberitahuan bila terjadi pelanggaran data (kepada
   otoritas dan kepada subjek data), dan berapa tenggatnya? Siapa yang
   bertanggung jawab memberi tahu — operator atau pelanggan?
8. **L-8.** Apakah diperlukan Data Protection Officer / pejabat pelindungan
   data, dan apakah perlu penilaian dampak (DPIA) mengingat konteks
   politik/sensitif?

### B. Aturan pemilu / kampanye

9. **L-9.** Apakah penggunaan Modul Calon selama masa kampanye tunduk pada
   aturan kampanye/pemilu tertentu (mis. soal dana kampanye, pelaporan, atau
   larangan tertentu)? Apakah Kadesa — sebagai alat bantu pribadi calon —
   masuk dalam ruang lingkup aturan itu, atau tidak?
10. **L-10.** Apakah ada batasan soal pencatatan data pemilih/warga selama
    kampanye yang memengaruhi fitur kontak warga (DATA_MODEL §4)? Apakah
    fitur itu sebaiknya **tidak pernah** diaktifkan, atau boleh dengan syarat?
11. **L-11.** Apakah ada kewajiban keterbukaan / pelaporan yang timbul dari
    penggunaan aplikasi ini (mis. bila dipakai untuk koordinasi tim kampanye)?
12. **L-12.** Apakah klaim "bukan sistem resmi pemerintah desa / bukan
    pengganti Siskeudes/Dukcapil" (MASTER §1) sudah cukup sebagai penafian,
    atau perlu penafian hukum tambahan di UI / syarat layanan?

### C. Kontrak & konsumen (billing)

13. **L-13.** Apakah kontrak cicilan Governance 12× Rp350.000 (total komitmen
    Rp4.200.000) dan ketentuan penghentian dini / tunggakan sudah sah sebagai
    kontrak konsumen Indonesia? Bagaimana denda / grace 7 hari harus
    dirumuskan?
14. **L-14.** Apakah kebijakan refund / cooling-off / pajak / invoice sudah
    sesuai ketentuan Indonesia dan ketentuan payment provider? (BILLING §9:
    belum final.)
15. **L-15.** Apakah syarat layanan + kebijakan privasi sudah ditulis dan
    ditinjau hukum sebelum checkout pertama? (Checkout wajib menampilkan
    syarat — BILLING §8 — tapi dokumen syaratnya sendiri belum ada.)

### D. Dari nobi (keputusan bisnis yang memengaruhi kepatuhan)

16. **L-16.** Apakah nobi sudah menunjuk / akan menunjuk penasihat hukum
    untuk review ini, dan kapan? (Tanpa ini, tidak ada tanggal produksi yang
    bisa dijanjikan.)
17. **L-17.** Keputusan region data + provider pembayaran — keduanya
    memengaruhi jawaban hukum di atas; mohon diputuskan sebelum Gate 3.
    (Region: sudah tetap Tokyo — lihat T-15. Provider: MANUAL dipilih —
    G1-Q1 (d) — webhook ditunda.)
18. **L-18.** Keputusan soal fitur kontak warga: apakah tetap gated-nonaktif,
    atau ada rencana mengaktifkannya? (Jawaban ini menentukan luasnya legal
    review.)

### 6.1 Risiko kepatuhan terbesar bila legal review dilewati

1. Memproses data warga tanpa dasar hukum yang jelas — terutama bila fitur
   kontak warga diaktifkan tanpa review.
2. Tidak bisa memenuhi hak penghapusan/akses subjek data — karena alur
   teknisnya belum dibangun.
3. Kontrak cicilan + auto-renew dipermasalahkan — karena ketentuan
   penghentian dini, refund, dan consent auto-renew belum ditinjau hukum.
4. Pelanggaran data tanpa rencana notifikasi — incident response
   (SECURITY_PRIVACY §6) belum punya tenggat + penanggung jawab notifikasi.

### 6.2 Pertanyaan tambahan Gate 2 untuk A0 / nobi (bukan legal, tapi memblokir)

| # | Pertanyaan | Mengapa memblokir |
|---|---|---|
| Q-A | Siapa memverifikasi pembayaran manual — operator platform atau Owner workspace? (T-3, C-3) | Menentukan aksi + peran + dual-control T-14 |
| Q-B | Siapa admin platform kedua untuk dual-control di atas Rp1.000.000? (T-14) | Tanpa ini dual-control tidak bisa dijalankan |
| Q-C | Apakah pemindaian malware untuk upload dipakai di Gate 2, atau dicatat hutang Gate 4? (§4.4) | Menentukan alur upload |
| Q-D | Kanal alert brute-force / keamanan ke operator apa (log saja, atau email/WhatsApp)? (T-8) | Menentukan implementasi alert |
| Q-E | Ambang agregasi 5 dan ambang dual-control Rp1.000.000 diterima, atau diubah? (T-13, T-14) | Nilai kerja A5, butuh pengesahan A0 |

---

## 7. Yang dari Space wajib dibuang di produksi (pengingat Gate 2)

Sakelar peran demo · tanpa-login · data lokal per perangkat tanpa sinkron ·
UI-hiding sebagai pengganti otorisasi · "Aktivitas Terbaru" sebagai pengganti
audit · undangan teks · dokumen metadata · export browser · seed + backfill
demo (termasuk backfill berbasis judul) · anggapan "QA LOLOS" Space = aman.
**Jangan pernah memasukkan data nyata ke Space; jangan pernah menunjukkan
Space sebagai bukti Kadesa "sudah aman"; jangan pernah menyalin kode/logika
Space ke repo produksi.**

Perubahan dari Gate 1 yang perlu dicatat: data lokal **sebagai lapisan
offline-first + auto-sinkron** justru DITAHANKAN (G1-R18) — yang dibuang
adalah data lokal **tanpa sinkron, tanpa auth, tanpa RLS**. Jangan salah
membuang lapisan offline-first yang sah.

---

## 8. Kriteria lolos Gate 2 (sisi A5 — satu gagal = Gate tidak lolos)

1. T-1, T-2, T-4, T-7, T-12 terpenuhi penuh (implementasi + tes).
2. T-3, T-5, T-6, T-8, T-9, T-10, T-11, T-13, T-14, T-15 berstatus
   SEBAGIAN/TERBUKA **hanya** bila hutangnya tercatat di §1 dengan pemilik
   + gate penutup — dan pembuktian A3 atas MFA/AAL (T-5) serta revoke-all
   (T-6) sudah dilaporkan (hasil boleh "tidak dapat ditegakkan" — yang
   tidak boleh adalah tidak dilaporkan).
3. RLS: semua tabel tenant punya policy; 10 kasus uji §4.6 hijau.
4. Matriks §3 hijau termasuk tes negatif server-side per peran.
5. Banned-field lint + grep kata terlarang hijau di CI.
6. Tidak ada temuan keamanan Critical/High terbuka.
7. Tidak ada secret/key di repo, log, atau bundle.
8. Desain mesin sinkron offline-first tertulis (T-11).
9. Legal review tetap dicatat BELUM SELESAI; tidak ada klaim sebaliknya di
   dokumen, UI, atau laporan mana pun.

---

## Lampiran — jejak silang

| Sumber | Dipakai di |
|---|---|
| `gate1-approval-package.md` §1.7, §6 (G1-R01–R18), §7 (G1-Q1–Q15) | T-1–T-15 mengikat; keputusan K-1–K-9 |
| `gate1/a5-security-validation.md` §1–§7 | 15 kontrol T-1–T-15; 18 pertanyaan legal §5.2; banned-field + kata terlarang |
| `KADES/docs/SECURITY_PRIVACY.md` §1–§7 + billing | Baseline keamanan; klasifikasi data; incident response |
| `KADES/docs/DATA_MODEL.md` §1–§8 | Skema; RLS intent §6; billing 13 tabel §8; resident_contacts gated §4 |
| `KADES/docs/API_CONTRACT.md` §1–§8 | Alur 7 langkah; capability matrix §3; aksi |
| `KADES/docs/BILLING_SUBSCRIPTION_SPEC.md` §5–§6, §9, §12–§13 | State machine; retensi 12 bulan (usulan); webhook/idempotensi |
| `KADES/docs/PWA_SPEC.md` §3, §6 | Cache rules; billing cache rule |
| `KADES/docs/MODULE_ACTIVATION_SPEC.md` §3, §6, §10 | Aktivasi modul Owner saja; data copy mengecualikan kontak warga |
| `kadesa-dashboard-handoff.md` §13.2 (R-12-11) | Editor draf saja; tidak terbit/hapus misi/ubah slug |

*— A5, Security & Privacy Engineer, Gate 2 Kadesa, 2026-12-08. Dokumen
persyaratan keamanan, bukan coding, bukan deploy, bukan nasihat hukum.*
