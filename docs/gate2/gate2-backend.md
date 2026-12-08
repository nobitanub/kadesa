# Gate 2 — Backend Fondasi Kadesa

**Proyek:** Kadesa v2.1 — Modul Calon (MVP) + Core Platform
**Gate:** 2 — Foundation, auth, workspace, RLS, module registry, billing schema
**Penulis:** A7 — Backend Engineer (Gate 2)
**Tanggal:** 2026-12-08
**Status:** Desain fondasi (bukan implementasi penuh; bukan MVP Gate 3)

## Dasar yang dikunci (jangan diubah sepihak)

| Sumber | Yang dipakai |
|---|---|
| `gate1-approval-package.md` | Verdict Gate 1 DISETUJUI nobi 2026-12-08; keputusan G1-R01–R18; ADR 0002–0007; persyaratan keamanan A5 T-1–T-15 |
| `KADES/docs/API_CONTRACT.md` | Aturan umum §1, `ActionResult<T>` §2, matriks kapabilitas §3, katalog aksi §4, billing §8 |
| `KADES/docs/DATA_MODEL.md` | 16 tabel aktif + 1 dorman + 13 tabel billing (§8) |
| `KADES/docs/SECURITY_PRIVACY.md` | Baseline keamanan §1, PWA/offline §5, keamanan billing |
| `KADES/docs/BILLING_SUBSCRIPTION_SPEC.md` | Katalog harga terkunci, state machine, renewal, grace 7 hari |
| `KADES/docs/MODULE_ACTIVATION_SPEC.md` | Lifecycle modul; Governance pasca-MVP, opt-in |
| `kadesa-dashboard-handoff.md` | Prototipe Space v1–v1.2 (referensi perilaku; Space JANGAN diubah) |

**Konteks produksi yang sudah dikunci:**

- Supabase produksi = proyek **"nobi Project"** yang SUDAH ADA, org `nobinubi` (FREE),
  ref `bfwtjoznirrnkkpzunzo`, region **Tokyo ap-northeast-1 (Nano)**. Jangan buat
  proyek baru, jangan pindah region.
- Pembayaran **MANUAL dulu** (G1-Q1 opsi (d), dipilih nobi 2026-12-08): transfer +
  verifikasi manual, tanpa provider otomatis di MVP. Webhook provider **DITUNDA**.
- Data lokal **TETAP + auto-sinkron** ke Supabase (G1-R18, amandemen ADR 0003):
  offline-first; Supabase sumber kebenaran. Yang tetap ditolak total adalah
  penyimpanan lokal sebagai pengganti autentikasi/peran.
- Legal review **BELUM dijawab** (G1-Q2) — produksi dilarang sebelum review selesai,
  tapi Gate 2 tetap jalan.
- GitHub owner produksi: org `nobitanub`, repo `nobitanub/kadesa` (repo menyusul
  sebagai bagian Gate 2; bukan bagian dokumen ini).
- Gate 2 = fondasi. **BUKAN** MVP lengkap (Gate 3), **BUKAN** PWA (Gate 4),
  **BUKAN** deploy Vercel (Gate 6). **Nol** Pilkada/dukungan/voting/profiling/
  microtargeting/Governance di MVP dan billing.

**Catatan kejujuran:** dokumen ini adalah **desain**. Tidak ada migrasi yang
dijalankan ke Supabase produksi, tidak ada kode yang di-deploy, tidak ada secret/
key/password yang ditulis di file mana pun. Skema SQL rinci ada di file pendukung
`gate2-backend-migrations.md`; protokol sinkron rinci di
`gate2-backend-sync-protocol.md`. Implementasi mengikuti dokumen ini di Gate 2/3.

---

## 0. Prinsip penegakan (mengikat semua operasi)

### 0.1 Urutan penegakan per operasi (server-side, tanpa kecuali)

Diambil dari Gate 1 §4.1 butir 2 + API_CONTRACT §1:

1. **Resolve user dari sesi** (cookie Supabase Auth, bukan header/payload client).
2. **Resolve keanggotaan aktif di workspace dari server** — `memberships` di mana
   `user_id = auth.uid()` dan `status = 'active'`. `workspace_id` TIDAK PERNAH
   diambil dari payload client.
3. **Cek kapabilitas peran** (matriks §2.1) + cek status modul (§3) + cek
   entitlement langganan (§4.8) bila operasi berbayar.
4. **Validasi payload Zod** (Zod server = sumber kebenaran).
5. **Eksekusi tenant-scoped** (`workspace_id` dari langkah 2).
6. **Tulis audit** bila disyaratkan (§8).
7. **Kembalikan `ActionResult<T>`**.

Kegagalan di langkah 1–3 mengembalikan error generik tanpa membocorkan detail
otorisasi internal (mis. jangan bedakan "workspace tidak ada" vs "bukan anggota"
kepada client yang tidak berhak — keduanya `NOT_FOUND`/`FORBIDDEN` generik).

### 0.2 Bentuk hasil standar

```ts
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string[]> } };
```

Tanpa stack trace, error SQL, secret, atau detail otorisasi internal.
Kode error kanonik: lihat Lampiran A.

### 0.3 Pembantu penegakan (pola, bukan kode final)

Setiap Server Action dibungkus pola yang sama (nama ilustratif):

```ts
// lib/server/guard.ts — pola
requireSession()            // → { user } atau UNAUTHENTICATED
requireMembership(wsSlug?)  // → { workspace, membership } atau FORBIDDEN/NOT_FOUND
                            //    workspace di-resolve dari slug rute ATAU dari
                            //    satu-satunya workspace aktif user; TIDAK dari body
requireCapability(m, 'Manage tasks')   // → FORBIDDEN bila peran tak punya kapabilitas
requireModuleActive(ws, 'candidate')   // → MODULE_NOT_ACTIVE bila modul tak aktif
requireEntitlement(ws, 'candidate')    // → SUBSCRIPTION_REQUIRED bila tak ada
                                        //    langganan aktif (§4.8, lihat G2-Q1)
withAudit(...)               // tulis audit_logs / subscription_audit_logs
```

Aturan impor (ADR 0002): UI hanya boleh mengimpor Server Action; service satu
domain dilarang mengimpor service domain lain; guard hidup di `lib/server/`
dan dipakai semua domain.

### 0.4 Validasi standar (API_CONTRACT §5 + Gate 1 §4.1 butir 6)

- Judul 3–120 karakter; deskripsi maks 5.000 karakter (atau batas field yang
  lebih kecil bila ada).
- Event `ends_at > starts_at`; `due_at` harus timestamp valid.
- Slug publik: lowercase alfanumerik + hyphen, unik.
- Perubahan peran tidak boleh memberi Owner lewat invite biasa.
- Upload file: allowlist MIME + ukuran maks + verifikasi signature file bila
  praktis (lihat §6.7).
- Telepon publik 9–15 digit, `+` di awal boleh, spasi/strip dinormalisasi dulu.
- Paginasi: cursor pagination `{ cursor?; limit }`, maks ditegakkan server (100).
- Semua tanggal disimpan UTC; zona tampil `Asia/Jakarta` (default
  `workspaces.timezone`).

### 0.5 Mesin status ditegakkan server (Gate 1 §4.1 butir 8)

| Entitas | Transisi legal |
|---|---|
| Tugas | `todo → in_progress → blocked/done/cancelled`; setiap transisi ditulis ke `task_status_history` (dengan `changed_by`, `changed_at`) |
| Agenda | `planned → confirmed → completed/cancelled`; `completed` WAJIB lewat `recordEventOutcome` |
| Program | `idea → planned → active → paused/completed/archived` (transisi bebas antar status non-terminal, tapi `archived` terminal untuk tulis operasional; `completed` terminal) |
| Visi/misi & profil | `draft ↔ published` per baris; edit butir published → hanya butir itu kembali `draft` |
| Langganan | lihat §4.6 (state machine billing) |

Transisi ilegal → error `INVALID_TRANSITION`. "Terlambat" = `due_at < hari ini
(WIB)`; "tepat waktu" = ada baris `task_status_history` ke `done` dengan
`changed_at <= due_at` (Gate 1 §1.4 butir 1–2).

### 0.6 Larangan hard delete (G1-R12)

**Tidak ada hard delete** untuk tugas/agenda/program:

- Tugas → `changeTaskStatus(→cancelled)` + mesin status server-side.
- Agenda → `cancelEvent`.
- Program → `archiveProgram`.

Hard delete HANYA `deleteDocument` dan `deleteVisionMissionItem` (dengan guard
minimal 1 misi, §6.3). Workspace tidak pernah dihapus sebagai efek samping
expiry/suspensi; penghapusan workspace hanya Owner + alur arsip tata kelola
data terpisah (G1-R09), bukan soft-delete baris. Konfirmasi hapus di UI wajib
menyebut dampak eksplisit ("dibatalkan/diarsipkan, bukan dihapus" — Gate 1 §4.3).

### 0.7 Undo (Gate 1 §4.1 butir 11)

Urungkan adalah pola **client-side** (snapshot + toast 8 detik + mutasi
kompensasi server), bukan operasi server. **Tidak ada endpoint `undo*`** di
produksi. Aksi demo Space (`seedDemo`, `clearAll`, `setDemoRole`,
`undoProfileVision`) **tidak ada** di API produksi.

---

## 1. Auth — Supabase Auth

### 1.1 Keputusan fondasi

| # | Keputusan | Dasar |
|---|---|---|
| A-1 | **Supabase Auth** (email + password) sebagai satu-satunya autentikasi produksi | ADR 0003; Gate 1 §1.2 |
| A-2 | **Cookie-based SSR** via `@supabase/ssr` (HTTP-only, SameSite=Lax, Secure di produksi). **Larangan token di localStorage** | A5 T-7; SECURITY_PRIVACY §1, §5 |
| A-3 | `workspace_id` / role / actor **TIDAK PERNAH** dipercaya dari payload client; selalu di-resolve server-side dari sesi + `memberships` | ADR 0003 (diamendemen G1-R18); Gate 1 §4.1 butir 3 |
| A-4 | **Verifikasi email wajib** sebelum akun bisa membuat/menerima workspace | A5 T-5 |
| A-5 | **MFA (TOTP) wajib untuk Owner dan Admin**; opsional untuk peran lain | A5 T-5 (lihat G2-Q4 soal tahapan) |
| A-6 | Tidak ada sakelar peran demo, tidak ada form login palsu, tidak ada mode demo di produksi (rekomendasi G1-R16; G1-Q4 masih menunggu nobi — bila nobi memilih workspace demo read-only terpisah, itu workspace nyata terpisah, bukan sakelar peran) | Gate 1 §1.5 butir 2–3 |
| A-7 | Service-role key **tidak pernah** sampai ke browser; hanya dipakai server-side untuk operasi yang memang butuh (verifikasi token undangan, operasi platform-admin) | ADR 0004; DATA_MODEL §6 |
| A-8 | `profiles.id` = `auth.users.id` (FK 1:1). Profil dibuat otomatis saat sign-up (trigger/database webhook) atau saat pertama kali login; `display_name` awal dari email/nama saat daftar | DATA_MODEL §3 |

### 1.2 Alur

#### 1.2.1 Daftar (sign-up) — Owner baru

1. Client kirim `email` + `password` + `display_name` ke Server Action
   `signUp` (atau Route Handler Auth Supabase; lihat §1.3).
2. Server: validasi Zod (email valid, password sesuai kebijakan §1.5),
   lalu `supabase.auth.signUp`.
3. Supabase kirim email verifikasi (link konfirmasi; provider email = bawaan
   Supabase di Gate 2 — lihat G2-Q10).
4. User klik link → email terverifikasi → sesi dibuat → redirect ke
   **setup workspace 3 langkah** (S-onboarding): (1) nama workspace + desa,
   (2) profil calon (nama/bio), (3) selesai → Beranda kosong (empty state).
5. Pembuatan workspace (`createWorkspace`) otomatis membuat baris:
   `workspaces` + `memberships` (pembuat = `owner`, `active`) +
   `workspace_modules` (candidate `active`, lihat §3) + `candidate_profiles`
   (draft) — semua dalam satu transaksi.
6. Produksi mulai dari **kosong**: tidak ada baris seed, tidak ada data demo
   (G1-R15/R16). Panduan 3 langkah menggantikan seed.

#### 1.2.2 Login

1. Client kirim `email` + `password` ke Server Action `signIn`.
2. Server: rate limit (§1.6) → `supabase.auth.signInWithPassword` →
   cookie sesi ditulis (HTTP-only) → audit `login_success`.
3. Middleware (lihat §1.4) memeriksa sesi di setiap request rute privat.
4. Bila user belum punya workspace aktif → redirect setup workspace.
   Bila punya >1 workspace → pemilih workspace (workspace aktif disimpan
   **server-side di cookie `kadesa_active_workspace` yang ditandatangani/
   httpOnly** — isinya hanya id workspace; keanggotaan tetap dicek ulang
   server-side di setiap request; nilai cookie yang dimanipulasi hanya
   berakibat `FORBIDDEN`, tidak pernah eskalasi karena membership selalu
   di-resolve dari `auth.uid()`).
5. Login gagal → audit `login_failed` (tanpa membedakan "email tak ada" vs
   "password salah" ke client — pesan generik "Email atau kata sandi salah").

#### 1.2.3 Logout

1. Server Action `signOut`: `supabase.auth.signOut` + hapus cookie sesi +
   hapus cookie workspace aktif.
2. Client **wajib menghapus seluruh salinan lokal offline** (IndexedDB
   `kadesa_local` + outbox) saat logout/ganti akun (SECURITY_PRIVACY §5;
   lihat §5.7). Logout yang gagal membersihkan cache lokal tetap dianggap
   logout server-side, tapi client menampilkan peringatan.
3. Setelah logout, rute privat redirect ke `/login`.

#### 1.2.4 Reset password

1. `requestPasswordReset(email)`: rate limit → `supabase.auth.resetPasswordForEmail`
   (link recovery berumur pendek, satu kali pakai). Respons selalu "Jika email
   terdaftar, tautan reset telah dikirim" — tanpa membocorkan keberadaan akun.
2. User klik link → halaman reset → `resetPassword(newPassword)`:
   validasi kebijakan kata sandi (§1.5) → `supabase.auth.updateUser`.
3. Setelah reset berhasil: **cabut semua sesi lain** user tersebut
   (kebijakan sesi §1.5) + audit `password_reset`.
4. Token recovery TIDAK PERNAH disimpan/dikirim lewat localStorage atau
   query param yang di-log.

#### 1.2.5 Undangan anggota (S03 — Invite acceptance)

1. Owner/Admin memanggil `inviteMember` (§2.4): email + peran (bukan Owner).
2. Server: buat token acak 32 byte (crypto), simpan **hanya `token_hash`
   (SHA-256)** di `invitations` + `expires_at` = now + 7 hari +
   `status='pending'` + `invited_by` (server-side). Token mentah hanya ada
   di email undangan — tidak disimpan di mana pun.
3. Email undangan berisi tautan `/invite/accept?token=…` (provider email
   Supabase di Gate 2 — G2-Q10).
4. Penerima (sudah punya akun / daftar dulu) memanggil `acceptInvitation`:
   server menghitung hash token, mencocokkan **tanpa pernah SELECT
   `token_hash` lewat peran aplikasi** (A5 T-9) — pencocokan dilakukan lewat
   fungsi Postgres `SECURITY DEFINER` atau service-role client server-side
   yang membandingkan hash; bila cocok + belum kedaluwarsa + belum dipakai →
   buat `memberships` (`active`, peran undangan) + `invitations.status =
   'accepted'`, `accepted_at = now` + audit. Token hangus setelah dipakai
   (satu kali pakai).
5. Undangan kedaluwarsa → `status='expired'` (ditandai saat dicek / oleh job
   berkala); Owner/Admin dapat `revokeInvitation` (`status='revoked'`,
   `revoked_at`). Token yang dicabut/kedaluwarsa ditolak `acceptInvitation`.
6. **Perubahan peran tidak boleh memberi Owner lewat alur ini**
   (API_CONTRACT §5; transfer Owner hanya via `transferWorkspaceOwnership`,
   §2.5).

### 1.3 Bentuk operasi auth (Server Action vs Supabase SDK)

| Operasi | Bentuk Gate 2 | Catatan |
|---|---|---|
| `signUp` | Server Action | Validasi Zod + `supabase.auth.signUp` + audit |
| `signIn` | Server Action | Rate limit + `signInWithPassword` + audit |
| `signOut` | Server Action | `signOut` + hapus cookie + perintah hapus cache lokal |
| `requestPasswordReset` | Server Action | Respons generik (tanpa oracle akun) |
| `resetPassword` | Server Action | Dijalankan dalam sesi recovery Supabase |
| `resendVerificationEmail` | Server Action | Rate limit ketat (1×/menit per email) |
| `acceptInvitation` | Server Action | Verifikasi hash token server-side (§1.2.5) |
| `revokeAllSessions` | Server Action | Owner untuk dirinya sendiri; dicatat audit; dipakai otomatis pasca-reset password & pasca-suspensi membership |
| `enableMfa` / `verifyMfa` / `disableMfa` | Server Action | TOTP via Supabase Auth MFA; `disableMfa` untuk Owner wajib konfirmasi + audit + tidak boleh menonaktifkan MFA Owner terakhir bila ada kebijakan (lihat G2-Q4) |
| `getSessionUser` | Helper server (bukan aksi publik) | Dipakai Server Components/middleware |

Login/logout/reset itu sendiri adalah panggilan Supabase Auth SDK dari
server — Server Action adalah pembungkus yang menambahkan validasi, rate
limit, dan audit. Tidak ada endpoint auth kustom yang menyimpan password
sendiri; password hanya ada di Supabase Auth (bcrypt).

### 1.4 Middleware & pelindung rute

- **Middleware** (`middleware.ts`): di setiap request, baca sesi dari cookie
  (`@supabase/ssr`), refresh bila perlu.
  - Rute publik: `/login`, `/reset-password`, `/invite/accept`, `/api/health`.
  - Rute privat tanpa sesi → redirect `/login`.
  - Rute privat dengan sesi → lanjut; **keanggotaan + kapabilitas dicek
    ulang di setiap Server Action / Server Component** (middleware TIDAK
    menggantikan guard aksi — defense-in-depth, ADR 0004).
- **Layout pelindung** `(app)/layout.tsx`: resolve user + workspace aktif +
  membership; bila membership `suspended` → halaman "Akses ditangguhkan"
  (tanpa data workspace); bila tidak ada membership → setup/pemilih workspace.
- **Rute `(public)`** (S20 profil publik): ditunda pasca-MVP; pratinjau di S05
  berlabel "BUKAN HALAMAN PUBLIK" dan hanya untuk anggota workspace.
- **CSP + security headers** diterapkan setelah uji kompatibilitas
  (SECURITY_PRIVACY §1); tidak ada token auth di header/URL kustom.

### 1.5 Kebijakan kata sandi & sesi (A5 T-5, T-6)

**Kata sandi (ditegakkan server; Supabase Auth sebagai pelaksana):**

- Minimal 10 karakter; wajib mengandung huruf + angka (disarankan: huruf
  besar/kecil + angka + simbol — validasi Zod menolak pola lemah yang umum,
  mis. hanya angka berurutan; daftar persis dikonfirmasi saat implementasi).
- Tidak boleh sama dengan email/nama tampil.
- Gagal login beruntun memicu penguncian sementara (§1.6), bukan penguncian
  akun permanen.

**Sesi (T-6 — kebijakan tertulis):**

| Aspek | Kebijakan Gate 2 |
|---|---|
| Access token | Umur default Supabase (1 jam); refresh otomatis via cookie refresh token |
| Refresh token | Rotasi tiap pemakaian (Supabase); reuse terdeteksi → cabut seluruh sesi user |
| Sesi per user | Maks 5 sesi aktif bersamaan; sesi ke-6 mencabut sesi terlama |
| Pencabutan saat membership `suspended` | Semua sesi user **untuk workspace itu** dicabut (middleware menolak akses workspace; `revokeAllSessions` dipanggil server-side saat `suspendMember`) |
| "Revoke all sessions" | Owner dapat mencabut semua sesinya sendiri dari Pengaturan → Keamanan; audit |
| Setelah reset password | Semua sesi lain dicabut otomatis (§1.2.4) |
| Setelah ganti peran ke/dari Admin/Owner | Sesi tetap, tapi kapabilitas dihitung ulang tiap request (tidak di-cache di cookie) |
| Cookie | HTTP-only, SameSite=Lax, Secure (produksi), Path=/; tanpa token di localStorage/sessionStorage (T-7) |
| Idle | Tidak ada timeout idle paksa di MVP (sesi mengikuti umur refresh token Supabase); ditinjau ulang bila legal review meminta |

### 1.6 Rate limit & audit login (A5 T-8)

Nilai per endpoint (ditegakkan server, berbasis IP + identifier; penyimpanan
counter di Postgres/Upstash — implementasi Gate 2 memilih media, nilai di
bawah mengikat):

| Endpoint | Batas | Jendela | Akibat lewat batas |
|---|---|---|---|
| `signIn` | 5 percobaan gagal | 15 menit per (IP + email) | Blokir sementara 15 menit + audit + alert bila pola menyebar |
| `signUp` | 5 | 1 jam per IP | Blokir sementara |
| `requestPasswordReset` | 3 | 1 jam per email | Respons generik tetap |
| `resendVerificationEmail` | 1 | 1 menit per email | — |
| `acceptInvitation` | 10 | 1 jam per IP | Blokir sementara |
| `inviteMember` | 10 | 1 jam per workspace | — |
| `createDocumentUploadUrl` | 20 | 1 jam per user | — |
| `syncPush` / `syncPull` | 60 | 1 menit per user | — (lihat §5.6) |
| `GET /api/health` | 60 | 1 menit per IP | — |
| Billing manual (`createManualCheckout`, `submitPaymentProof`) | 10 | 1 jam per workspace | — |

- Setiap login gagal ditulis ke audit (aksi `login_failed`, metadata
  allowlist: `email_hash` (SHA-256), `ip_hash`, `user_agent` ringkas) —
  **tanpa menyimpan password percobaan atau password hash**.
- **Alert brute-force:** ≥ 20 login gagal / 15 menit dari satu IP, atau
  ≥ 50 gagal / 1 jam ke satu email → alert ke operator platform (kanal
  alert ditentukan saat implementasi Gate 2; log audit wajib ada apa pun
  kanalnya).
- Respons rate-limit: `RATE_LIMITED` + `Retry-After` (header), tanpa
  membocorkan ambang persis ke client di luar header standar.

### 1.7 Yang TIDAK ada di auth Gate 2

- Login pihak ketiga (Google/dll.) — tidak di MVP.
- Login via OTP SMS/WA — tidak di MVP.
- Mode demo / sakelar peran — dilarang total di produksi.
- "Ingat saya" yang memperpanjang refresh token tanpa batas — tidak ada;
  umur sesi mengikuti §1.5.
- Penyimpanan `workspace_id`/role di localStorage — dilarang (ADR 0003).

---

## 2. Workspace, membership & peran produksi (matriks G1-R05)

### 2.1 Matriks kapabilitas produksi

**Matriks Space BUKAN matriks produksi (G1-R05).** Matriks di bawah ini =
API_CONTRACT §3 + DATA_MODEL §6 + R-12-11 + tambahan A5 (T-1–T-4).
Satu-satunya sumber kebenaran kapabilitas adalah tabel ini + helper
`requireCapability` (§0.3). UI menyembunyikan tombol di luar hak (bukan
disabled — Gate 1 §1.4 butir 13); server tetap menegakkan.

| Kapabilitas | Owner | Admin | Editor | Coordinator | Member | Auditor |
|---|---:|---:|---:|---:|---:|---:|
| View dashboard | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Manage workspace (pengaturan workspace, preferensi notifikasi) | ✓ | ✓ | – | – | – | – |
| Manage members (undang, ubah peran, tangguhkan) | ✓ | ✓ | – | – | – | – |
| Transfer ownership | ✓ (hanya Owner) | – | – | – | – | – |
| Edit public profile (draf) | ✓ | ✓ | ✓ | – | – | – |
| **Publish public content** (T-1) | ✓ | ✓ | – | – | – | – |
| Manage programs | ✓ | ✓ | ✓ | ✓ | – | – |
| Manage agenda | ✓ | ✓ | ✓ | ✓ | assigned | read |
| Manage tasks | ✓ | ✓ | ✓ | ✓ | assigned | read |
| Manage documents | ✓ | ✓ | ✓ | limited | limited | read |
| View audit logs | ✓ | ✓ | – | – | – | ✓ |
| Export reports | ✓ | ✓ | ✓ | limited | – | ✓ |
| **Manage billing** (T-3) | ✓ | – | – | – | – | – |
| **Activate module** (T-4) | ✓ | – | – | – | – | – |
| Manage module settings (S21, modul aktif) | ✓ | ✓ | – | – | – | – |

**Catatan matriks:**

- **T-1 `Publish` terpisah dari `Edit`:** Editor boleh menyunting draf profil/
  visi/misi, tetapi TIDAK boleh menerbitkan (`publishCandidateProfile`,
  `publishVisionMissionItem`). Penerbitan = Owner/Admin saja. Alasan: konten
  yang diterbitkan adalah wajah publik calon; draf vs terbit adalah batas
  otorisasi, bukan sekadar status.
- **T-3 Billing:** default Owner saja. Admin TIDAK melihat/mengelola info
  finansial di MVP (DATA_MODEL §8: anggota tim tidak mendapat visibilitas
  finansial tanpa capability billing eksplisit). Bila nobi kelak meminta
  Admin bisa melihat ringkasan langganan, itu perubahan matriks eksplisit,
  bukan default.
- **T-4 Aktivasi modul:** Owner saja (termasuk aktivasi Governance pasca-MVP
  dan penangguhan/pengaktifan ulang modul — lihat §3).
- **Manage workspace** mencakup `updateWorkspaceSettings` (nama, wilayah,
  timezone, `notification_prefs`) — Owner/Admin.
- **Manage members** mencakup undang/ubah peran/tangguhkan/cabut undangan —
  Owner/Admin. Owner tidak dapat ditangguhkan/dihapus; Owner tidak dapat
  menurunkan dirinya sendiri kecuali lewat transfer kepemilikan (§2.5).
- **Auditor** read-only di semua domain + boleh export + boleh baca audit log.
  Auditor tidak bisa menulis apa pun dan tidak bisa melihat kontak warga
  (fitur gated, tidak ada di MVP).
- **Member tidak boleh export** (API_CONTRACT §3); **Auditor boleh export**.

### 2.2 Definisi operasional "limited" / "assigned" (A5 T-2)

Definisi ini operasional dan ditegakkan server-side di setiap aksi
(mengisi kekosongan R-6).

#### 2.2.1 `assigned` (Member — agenda & tugas)

Member dengan kapabilitas `assigned` hanya boleh beroperasi pada baris yang
**ditugaskan/dimiliki dirinya**:

- **Tugas:** Member boleh membaca tugas yang `assignee_user_id = dirinya`
  (atau tugas tanpa assignee? **Tidak** — tugas tanpa assignee tidak terlihat
  Member kecuali ia pembuatnya; lihat butir di bawah). Member boleh
  `changeTaskStatus` HANYA pada tugas yang ditugaskan kepadanya, dan hanya
  transisi yang legal menurut mesin status (§0.5). Member boleh `createTask`
  HANYA dengan `assignee_user_id = dirinya` (tidak boleh membuat tugas untuk
  orang lain). Member TIDAK boleh `assignTask`, `updateTask` milik orang lain,
  atau mengubah `program_id`/`due_at` tugas orang lain.
- **Agenda:** Member boleh membaca event yang `owner_user_id = dirinya` ATAU
  dirinya tercantum di `participants`. Member boleh `recordEventOutcome`
  HANYA bila ia `owner_user_id` event itu. Member TIDAK boleh
  `createEvent`/`updateEvent`/`cancelEvent` (membuat agenda adalah
  Coordinator ke atas).
- **Pengecualian baca dashboard:** Member tetap melihat KPI/agregat dashboard
  (`getDashboard`) — agregat dihitung server-side dari data workspace, tanpa
  membocorkan baris yang bukan haknya (mis. daftar tugas di dashboard Member
  hanya tugasnya sendiri; angka agregat boleh tampil karena itu angka
  workspace, bukan isi baris orang lain).
- **Pembuat (created_by):** Member yang membuat tugas untuk dirinya sendiri
  adalah pembuat sekaligus assignee — ia boleh `updateTask` pada tugas itu
  selama masih assignee-nya.

#### 2.2.2 `limited` (Coordinator/Member — dokumen; Coordinator — export)

- **Dokumen — Coordinator (`limited`):** boleh upload + ubah metadata dokumen
  **miliknya sendiri** (`uploaded_by = dirinya`); boleh membaca dokumen
  `visibility='team'` + dokumennya sendiri; TIDAK boleh menghapus dokumen
  orang lain; TIDAK boleh mengubah `visibility` ke `public` (nilai `public`
  DITAHAN sampai S20 diputuskan — G1-R08; upaya set `public` ditolak
  `VALIDATION_FAILED`); TIDAK boleh mengubah metadata dokumen orang lain.
- **Dokumen — Member (`limited`):** boleh membaca dokumen `visibility='team'`
  + dokumen `private` miliknya sendiri; boleh upload dokumen **miliknya
  sendiri dengan `visibility='private'` saja** (tidak boleh membuat dokumen
  `team` — itu butuh Coordinator ke atas); TIDAK boleh menghapus dokumen
  (penghapusan dokumen = Owner/Admin/Editor/pemilik dokumen? — keputusan:
  pemilik dokumen boleh `deleteDocument` dokumennya sendiri; Member boleh
  menghapus dokumennya sendiri; orang lain tidak. Lihat §6.7).
- **Export — Coordinator (`limited`):** boleh `exportOperationalReport`
  HANYA dengan `scope='own'` (tugas/agenda/program yang ia miliki atau yang
  ditugaskan kepadanya; tanpa bagian Tim, tanpa bagian Dokumen orang lain,
  tanpa bagian audit). Export `scope='workspace'` (lengkap) = Owner/Admin/
  Editor/Auditor. Member: tidak boleh export sama sekali.
- **Dokumen `public`:** RLS default `private`; nilai `public` ditahan (G1-R08)
  — sampai S20 diputuskan, tidak ada dokumen yang dapat dibaca publik.

### 2.3 Workspace — lifecycle

| Operasi | Aturan |
|---|---|
| `createWorkspace` | User terverifikasi email; nama 3–80 karakter; slug otomatis dari nama (unik, lowercase alfanumerik + hyphen); `timezone` default `Asia/Jakarta`; pembuat = Owner. Satu user boleh punya banyak workspace (pemilih workspace, §1.2.2). |
| `getWorkspace` | Anggota aktif saja; kembalikan data workspace + peran pemanggil + status modul + status langganan (ringkas, tanpa angka finansial bila pemanggil bukan Owner). |
| `updateWorkspaceSettings` | Owner/Admin; audit. Field: `name`, `village_name`, `district_name`, `regency_name`, `province_name`, `timezone`, `notification_prefs` (jsonb allowlist — G1-R07). |
| Slug | Unik global (`workspaces.slug` unique). Slug workspace ≠ `public_slug` profil calon (keduanya unik, namespace berbeda). |
| Penghapusan workspace | **Bukan soft-delete** (G1-R09). Hanya Owner + workflow tata kelola data terpisah (pasca-MVP, menunggu legal review): arsip → retensi → hapus sesuai UU PDP. Tidak ada aksi hapus workspace di Gate 2. Expiry/suspensi langganan TIDAK PERNAH menghapus workspace. |

**Preferensi notifikasi** (`workspaces.notification_prefs`, G1-R07): jsonb
dengan allowlist key saja, mis. `{ "digest_daily": true, "task_reminder": true,
"billing_reminder": true }`. Key di luar allowlist ditolak Zod. Default semua
`true` kecuali yang dimatikan Owner/Admin.

### 2.4 Membership & undangan

| Operasi | Aturan |
|---|---|
| `inviteMember` | Owner/Admin; email + peran (`admin/editor/coordinator/member/auditor` — BUKAN `owner`); satu undangan aktif per (workspace, email) — undangan lama yang masih `pending` harus dicabut dulu atau kedaluwarsa; rate limit §1.6; audit. |
| `listMembers` | Anggota aktif; tampilkan nama, peran, status, `created_at`. Owner selalu di urutan pertama dan berlabel. |
| `listInvitations` | Owner/Admin; tampilkan status (`pending/accepted/expired/revoked`) + `expires_at`. |
| `revokeInvitation` | Owner/Admin; `status='revoked'`, `revoked_at=now`; audit. |
| `acceptInvitation` | Lihat §1.2.5. |
| `updateMemberRole` | Owner/Admin; target harus anggota aktif; **tidak boleh memberi Owner**; tidak boleh mengubah peran Owner; tidak boleh mengubah peran diri sendiri menjadi lebih tinggi (Admin tidak bisa menaikkan dirinya ke Owner — hanya transfer); audit + notifikasi ke target. |
| `suspendMember` | Owner/Admin; target bukan Owner; **wajib alih tugas aktif** (lihat §2.6); status → `suspended`; semua sesi workspace target dicabut (§1.5); audit + notifikasi. |
| `reactivateMember` | Owner/Admin; `suspended` → `active`; audit. (Nama kanonik: `reactivateMember` — melengkapi `suspendMember` dari API_CONTRACT §4.) |
| `removeMember` | **TIDAK ADA.** Tidak ada `deleteMember` (Gate 1 §4.2). Anggota yang keluar ditangani lewat `suspendMember` + alih tugas. Penghapusan keanggotaan permanen = workflow tata kelola data terpisah (legal review). |

**Status membership:** `invited` (baris dibuat saat undangan diterima? —
keputusan: baris `memberships` dibuat saat `acceptInvitation`, langsung
`active`; status `invited` dipakai untuk baris membership yang dibuat
bersamaan dengan undangan bila implementasi memilih begitu — **diputuskan:
tidak dipakai**; undangan hidup di `invitations`, membership hanya
`active`/`suspended`. Ini menyederhanakan mesin status dan menghindari
baris membership menggantung.) — *Keputusan desain Gate 2; bila validator
Gate 2 keberatan, `invited` dapat ditambahkan tanpa mengubah API.*

### 2.5 Transfer kepemilikan

`transferWorkspaceOwnership` — hanya Owner, dengan pengaman berlapis:

1. Input: `new_owner_user_id` (harus anggota **aktif** workspace, bukan
   Auditor? — keputusan: target boleh peran apa pun kecuali Auditor, karena
   Auditor read-only; target Auditor harus diubah perannya dulu) +
   konfirmasi eksplisit (`confirmation_text` berisi nama workspace, divalidasi
   Zod) — konfirmasi bukan sekadar checkbox.
2. Server (transaksi tunggal): cek pemanggil = Owner aktif → cek target =
   anggota aktif → ubah peran pemanggil lama `owner → admin` → ubah peran
   target `→ owner` → audit (`ownership_transferred`, metadata: old/new
   owner id) → notifikasi ke kedua pihak + seluruh Admin.
3. Tidak ada jendela tanpa Owner: transaksi atomik; bila gagal di tengah,
   seluruhnya batal.
4. Owner lama TIDAK otomatis kehilangan akses (menjadi Admin); bila Owner
   lama ingin keluar, itu `suspendMember` oleh Owner baru.
5. Bila workspace punya langganan aktif, langganan **tetap milik workspace**
   (bukan individu) — `subscriptions.workspace_id` tidak berubah; yang
   berubah hanya siapa yang memegang capability billing (Owner baru).
   Pembeli/langganan tercatat atas `user_id` pembeli awal di snapshot
   kontrak (immutable), tetapi pengelolaan berjalan mengikuti peran Owner
   aktif. (Ketegangan ini dicatat sebagai G2-Q11 — lihat §10.)

### 2.6 Suspend member — alih tugas wajib

` suspendMember` menolak bila target masih punya tugas/agenda aktif tanpa
pengalihan:

1. Input wajib: `reassign_to_user_id` (anggota aktif, bukan target, bukan
   Auditor) ATAU `reassign_to_user_id = null` + `unassign: true` (tugas
   menjadi tanpa assignee — hanya untuk tugas; agenda tanpa PIC memang
   kondisi nyata, G1 §3.2 T-7).
2. Server (transaksi): alihkan semua `tasks` aktif (`todo/in_progress/
   blocked`) milik target → penerima (tulis audit per tugas? — audit
   ringkas: satu baris audit `member_tasks_reassigned` + hitungan; detail
   per tugas di `task_status_history`? — tidak, pengalihan bukan perubahan
   status; catat di `audit_logs` metadata `{ task_ids_count, to_user_id }`) +
   alihkan `events` aktif milik target sebagai `owner_user_id` → penerima
   (atau `null` bila `unassign`) + `programs.owner_user_id` milik target →
   penerima/null + ubah membership → `suspended` + cabut sesi + notifikasi.
3. Tugas `done/cancelled` tidak dialihkan (riwayat tetap milik target).

---

## 3. Module registry

### 3.1 Katalog modul (`modules`)

| `key` | `name` | `availability` | Status Gate 2 |
|---|---|---|---|
| `candidate` | Modul Calon | `available` | **Aktif default** — diprovisi untuk setiap workspace baru |
| `governance` | Modul Kepala Desa | `planned` | **DORMAN** — tidak ada workflow, tidak ada aktivasi, tidak ada pemetaan peran |

Tabel `modules` dibaca publik (katalog), ditulis server-only (platform admin).
Menambah modul baru = migrasi + ADR, bukan aksi runtime.

### 3.2 `workspace_modules` — status per workspace

| Field | Aturan |
|---|---|
| `status` | `available` / `active` / `suspended` / `archived` (DATA_MODEL §2). Unik `(workspace_id, module_key)`. |
| Candidate | Baris dibuat saat `createWorkspace` dengan `status='active'`, `activated_by` = pembuat, `activated_at` = now. **Catatan:** "aktif" di registry ≠ "boleh operasi berbayar" — operasi berbayar masih digate entitlement langganan (§4.8, G2-Q1). |
| Governance | **Tidak ada baris** `workspace_modules` untuk `governance` di workspace mana pun selama MVP. Tidak adanya baris = modul tidak aktif. |
| Perubahan status | Hanya Owner (capability `Activate module` untuk aktivasi; `Manage module settings` untuk pengaturan modul aktif). Setiap perubahan tercatat di `module_audit_events` (server-only tulis). |
| `settings` jsonb | Allowlist saja, per modul. Untuk candidate di MVP: `{}` (kosong) — tidak ada pengaturan modul calon yang butuh jsonb bebas. Key baru wajib didaftarkan di allowlist + Zod. |

### 3.3 Governance DORMAN — larangan eksplisit Gate 2

Yang **TIDAK ADA** di Gate 2 (dan tidak boleh ditambahkan tanpa keputusan
pasca-MVP + kontrak terpisah + legal review):

- ❌ Endpoint/Server Action aktivasi Governance (`activateGovernance` atau
  sejenis) — **nol endpoint Governance di MVP** (Gate 1 §4.4).
- ❌ Aktivasi otomatis dari hasil apa pun (hasil pemilihan, perubahan status
  profil, kalender, field apa pun).
- ❌ Pemetaan peran otomatis (anggota Calon → peran Governance).
- ❌ Penyalinan data Calon → Governance (workflow copy-data MODULE_ACTIVATION_SPEC
  §6 adalah pasca-MVP; tidak ada aksi copy di Gate 2).
- ❌ Navigasi Governance (S22) — tampil di S21 hanya sebagai kartu
  "tersedia/terkunci" (lihat §3.4).
- ❌ Tabel Governance apa pun; tidak ada `module_entitlements` untuk
  `governance` sampai kontrak + pembayaran awal terverifikasi (pasca-MVP).
- ❌ Perubahan/mutasi/penghapusan data Calon oleh apa pun yang bernama
  Governance.

**Guard:** setiap Server Action domain Calon memanggil
`requireModuleActive(ws, 'candidate')`. Bila suatu hari ada aksi Governance,
guard yang sama (`requireModuleActive(ws, 'governance')`) akan menolak
dengan `MODULE_NOT_ACTIVE` karena barisnya tidak ada — penolakan ini
ditegakkan di lapisan aplikasi DAN di RLS (tidak ada tabel Governance =
tidak ada yang bisa dibaca).

### 3.4 S21 Manajemen modul (kerangka Gate 2/3)

Operasi baca yang disiapkan di Gate 2 (UI S21 di Gate 3):

- `listWorkspaceModules` — anggota aktif; kembalikan `{ module_key, status,
  activated_at }` untuk `candidate` + entri `governance` dengan
  `status='locked'` (turunan dari tidak adanya baris — BUKAN baris di DB).
- `getModuleCatalog` — katalog publik `modules` (nama, deskripsi,
  availability).
- Kartu Governance di S21 menampilkan "Tersedia — memerlukan aktivasi
  terpisah pasca-MVP" + tombol yang **tidak mengarah ke aktivasi** (mengarah
  ke penjelasan/permintaan info ke Owner). Tidak ada alur yang bisa diklik
  menuju aktivasi di MVP.

### 3.5 Audit modul (`module_audit_events`)

Ditulis server-only untuk: aktivasi, penonaktifan, penangguhan,
pengaktifan ulang, penugasan peran modul, penyalinan data (bila kelak ada).
`metadata` jsonb allowlist saja, tanpa secret. Anggota aktif boleh baca
(untuk modul workspace-nya); tulis hanya server.

---

## 4. Billing manual (tanpa provider)

### 4.1 Keputusan fondasi

| # | Keputusan | Dasar |
|---|---|---|
| B-1 | **Pembayaran MANUAL** (G1-Q1 opsi (d), dipilih nobi): transfer bank + verifikasi manual oleh **operator platform**. Tanpa provider otomatis di MVP | Gate 1 §7.1 G1-Q1 |
| B-2 | **Webhook provider DITUNDA.** Tidak ada `POST /api/payments/webhooks/{provider}`, tidak ada variabel env provider/webhook secret di Gate 2 (D-4 ditunda sampai provider dipilih) | Gate 1 §4.4; §1.6 D-4 |
| B-3 | **Verifikator = operator platform**, BUKAN workspace Owner. Workspace Owner adalah **pembeli** (customer); yang memverifikasi adalah pihak yang menerima transfer (platform). Peran platform-admin terpisah dari peran workspace (lihat §4.3) | BILLING_SPEC §1 (developer/operator = platform provider; individu = customer) |
| B-4 | **Dual-control** untuk rekonsiliasi/aktivasi billing manual (A5 T-14): verifikasi bukti bayar dan persetujuan aktivasi dilakukan **dua operator berbeda** | Gate 1 §1.7 T-14 |
| B-5 | Harga dari **katalog berversi** (`subscription_price_versions`); server menghitung jumlah dari price version yang sedang terbit — **tidak pernah** percaya jumlah dari client | API_CONTRACT §8; BILLING_SPEC §10 |
| B-6 | **Snapshot harga immutable** di `subscriptions` (plan_code/name, durasi, jumlah, `price_version_id`, `terms_version`); perubahan katalog hanya memengaruhi checkout baru | DATA_MODEL §8; BILLING_SPEC §10 |
| B-7 | Status langganan, invoice, payment, dan cicilan **independen dan konsisten** (tidak ada satu field status yang menimpa yang lain) | BILLING_SPEC §5–§6 |
| B-8 | Semua jumlah = **BIGINT rupiah** (integer). Tidak ada float untuk uang | DATA_MODEL §8 |
| B-9 | **Tidak ada penyimpanan** nomor kartu/CVV/kredensial bank/secret provider. Bukti bayar = file gambar/PDF yang diunggah customer ke bucket privat | SECURITY_PRIVACY (billing) |
| B-10 | Kedaluwarsa/suspensi **tidak pernah menghapus data**; akses tulis berbayar dimatikan, akses arsip/export yang diizinkan tetap ada | BILLING_SPEC §7, §9 |

### 4.2 Katalog harga terkunci (launch baseline)

| Modul / paket | Durasi | Pembayaran | Total |
|---|---|---|---|
| Candidate Starter | 3 bln | Upfront | Rp899.000 |
| Candidate Standard | 6 bln | Upfront | Rp1.490.000 |
| Candidate Extended | 9 bln | Upfront | Rp1.990.000 |
| Candidate Full Preparation | 12 bln | Upfront | Rp2.390.000 |
| Village Governance Annual (upfront) | 12 bln | Upfront | Rp3.600.000 |
| Village Governance Annual (cicilan) | 12 bln | 12 × Rp350.000 | Rp4.200.000 total komitmen |
| Ekstensi Candidate (bila penundaan resmi terdokumentasi) | 1 bln | Upfront | Rp199.000 |
| Ekstensi Candidate | 3 bln | Upfront | Rp499.000 |
| Ekstensi Candidate | 6 bln | Upfront | Rp899.000 |

Aturan katalog:

- Harga di atas adalah **baseline launch** — disimpan sebagai
  `subscription_price_versions` (bukan konstanta hardcode di kode).
  Admin platform dapat menerbitkan versi harga baru untuk checkout
  mendatang; kontrak/invoice yang ada **tidak berubah**.
- Candidate **fixed-term, tanpa auto-renew** (BILLING_SPEC §4). Perpanjangan =
  pembelian manual baru (paket baru atau ekstensi).
- Governance = kontrak tahunan 12 bulan yang terpisah; cicilan tetap kontrak
  12 bulan (bukan langganan bulanan); cicilan adalah komitmen pembayaran,
  bukan opsi berhenti bulanan.
- Katalog harga boleh dibaca publik (`listSubscriptionPlans`); penerbitan
  harga hanya operator platform (server-only).
- **Jangan tampilkan harga di dashboard operasional** (Gate 1 §2.2).

### 4.3 Peran platform (operator) — terpisah dari peran workspace

Verifikasi manual butuh aktor yang bukan customer. Desain Gate 2:

- Tabel **`platform_admins`** (baru, di luar DATA_MODEL v2.1 — tambahan
  Gate 2): `user_id uuid PK` (FK ke auth.users), `granted_by uuid`,
  `granted_at timestamptz`, `revoked_at timestamptz nullable`,
  `scope text` (`billing_verify` / `billing_approve` / `price_publish` /
  `platform_admin` — satu baris per scope, atau satu baris + array scope;
  diputuskan: **satu baris per (user_id, scope)** agar pencabutan per-scope
  mudah).
- Baris pertama dibuat **manual oleh nobi** (seed platform-admin via
  Supabase SQL langsung / dashboard Supabase, bukan via aksi aplikasi —
  tidak ada aksi aplikasi yang bisa memberi scope platform; ini mencegah
  eskalasi lewat aplikasi). Siapa operator pertama = **G2-Q9** (nobi
  menunjuk).
- Semua aksi operator billing (§4.9) memeriksa `platform_admins` server-side
  (bukan peran workspace). Operator platform **tidak otomatis** punya akses
  baca data operasional workspace — verifikasi billing hanya melihat:
  invoice, payment proof, jumlah, dan metadata langganan (bukan isi tugas/
  dokumen/agenda workspace). RLS billing memisahkan ini (§4.10).
- Dual-control (§4.7): `verified_by` ≠ `approved_by` ditegakkan server
  (bila sama → `FORBIDDEN` + audit `dual_control_violation_attempt`).

### 4.4 Skema billing — 13 tabel (11 dibuat di Gate 2, 2 ditunda)

Sesuai DATA_MODEL §8 + Gate 1 §3.1 (13 tabel, G1-R17 mengoreksi "12"):

| # | Tabel | Gate 2 |
|---|---|---|
| 1 | `subscription_plans` | ✅ dibuat — katalog paket (module, durasi, mata uang, status publikasi) |
| 2 | `subscription_price_versions` | ✅ dibuat — snapshot harga/feature immutable per versi; `is_published`, `published_at`, `published_by` |
| 3 | `subscriptions` | ✅ dibuat — kontrak (field wajib DATA_MODEL §8, lihat §4.5) |
| 4 | `subscription_invoices` | ✅ dibuat — header invoice, jumlah, jatuh tempo, status |
| 5 | `subscription_installments` | ✅ dibuat — jadwal 12 cicilan (Governance; kosong untuk Candidate upfront) |
| 6 | `subscription_payments` | ✅ dibuat — transaksi pembayaran **terverifikasi manual** + status verifikasi (§4.7) |
| 7 | `subscription_renewal_consents` | ✅ dibuat — consent auto-renew Governance (opt-in; eksekusi manual, §4.8) |
| 8 | `subscription_events` | ✅ dibuat — riwayat lifecycle append-only |
| 9 | `module_entitlements` | ✅ dibuat — grant akses modul dari langganan aktif |
| 10 | `subscription_refunds` | ✅ dibuat — permintaan + hasil refund manual |
| 11 | `subscription_audit_logs` | ✅ dibuat — perubahan administratif & customer-visible atas kontrak |
| 12 | `payment_webhook_events` | ⏸️ **DITUNDA** — tidak ada provider di MVP; dibuat saat provider dipilih (pasca-MVP) |
| 13 | `subscription_addons` | ⏸️ **DITUNDA** — add-on tidak diperlukan untuk launch (BILLING_SPEC §10); skema dirancang, tabel dibuat bila add-on pertama didefinisikan |

**Field wajib `subscriptions`** (DATA_MODEL §8): `user_id` (customer/pembeli),
`workspace_id`, `module_type` (`candidate` / `village_governance`), `plan_id`,
`plan_code_snapshot`, `plan_name_snapshot`, `duration_months`,
`contract_starts_at`, `contract_ends_at`, `status`, `billing_frequency`,
`contract_amount`, `installment_amount`, `installment_count`, `currency`,
`price_version_id`, `renewal_mode`, `auto_renew_enabled`,
`auto_renew_consent_at`, `terms_version`, `grace_period_days`, timestamps.
**Tambahan Gate 2 (manual):** `payment_method text` = `'manual_transfer'`
(allowlist; nilai lain ditolak sampai provider ada), `idempotency_key text
unique` (checkout), `manual_payment_instructions_version text` (versi teks
instruksi transfer yang ditampilkan saat checkout — supaya yang ditampilkan
ke customer tercatat).

**Field tambahan `subscription_payments` (manual):**
`invoice_id`, `subscription_id`, `amount_bignum` (BIGINT, harus = jumlah
invoice), `currency`, `method='manual_transfer'`, `proof_storage_path`
(bucket `payment-proofs`, nullable sampai bukti diunggah),
`proof_uploaded_at`, `verification_status` (`pending_verification` /
`verified` / `rejected` — status verifikasi, terpisah dari status
pembayaran), `status` (`pending` / `verified` / `rejected` — status
pembayaran; lihat §4.7), `verified_by`, `verified_at`, `approved_by`,
`approved_at`, `rejection_reason`, `bank_reference_note` (catatan referensi
transfer yang diketik customer, mis. "TRF BCA 1234" — teks bebas maks 200
karakter, bukan kredensial), `idempotency_key unique`.

**Field tambahan `subscription_invoices`:** `invoice_number` (unik,
format `KD-YYYYMM-XXXX` — dibuat server), `payment_window_ends_at`
(batas bayar manual, §4.5), `paid_at`, `void_reason`.

### 4.5 Alur pembayaran manual end-to-end (level kontrak)

```
Owner (customer)                                  Operator platform
──────────────                                    ─────────────────
1. listSubscriptionPlans
   → katalog + harga aktif
2. createManualCheckout
   (module, plan, frekuensi,
    terms_version + consent)
   → subscription `pending_payment`
   + invoice `pending` (snapshot harga)
   + idempotency_key
3. Tampilkan instruksi transfer:
   rekening operator, jumlah PERSIS,
   nomor invoice, batas bayar
   (payment_window_ends_at = now + 3×24 jam *)
4. Customer transfer via bank
   (di luar aplikasi)
5. submitPaymentProof
   → upload bukti (gambar/PDF)
   → payment `pending_verification`
   + invoice tetap `pending`
                                              6a. verifyManualPayment
                                                  (operator A: cocokkan
                                                  bukti vs mutasi bank)
                                                  → verified_by, status
                                                  `verified` (payment)
                                              6b. approveManualPaymentActivation
                                                  (operator B ≠ A:
                                                  dual-control)
                                                  → invoice `paid`
                                                  → subscription `active`
                                                  (contract_starts_at =
                                                  now, ends_at = start +
                                                  duration)
                                                  → module_entitlements
                                                  dibuat
                                                  → subscription_events +
                                                  subscription_audit_logs
                                                  → notifikasi ke Owner
   ── atau ──
                                              6c. rejectManualPayment
                                                  (operator A/B + alasan)
                                                  → payment `rejected`
                                                  → invoice kembali
                                                  `pending` (boleh unggah
                                                  ulang bukti) atau `void`
                                                  bila jendela bayar habis
                                                  → notifikasi + audit
7. Owner melihat status di
   getMySubscriptions /
   getSubscriptionDetails
```

\* Jendela bayar 3×24 jam = nilai desain Gate 2 (lihat **G2-Q3** — butuh
konfirmasi nobi; bila belum dikonfirmasi, nilai ini yang dipakai dan dicatat
sebagai asumsi).

**Aturan-aturan alur:**

- **(i) Checkout idempotent:** `createManualCheckout` memakai
  `idempotency_key` dari client (uuid per percobaan checkout). Retry dengan
  key sama → kembalikan checkout yang sama (bukan duplikat). Satu workspace
  hanya boleh punya **satu** `pending_payment` aktif per modul — checkout
  kedua untuk modul yang sama ditolak `CONFLICT` sampai yang pertama
  selesai/kedaluwarsa/void.
- **(ii) Jumlah dari server:** jumlah invoice dihitung server dari
  `subscription_price_versions` yang sedang terbit. Client tidak pernah
  mengirim jumlah. `amount` dari client (bila ada) diabaikan/ditolak.
- **(iii) Consent tidak prechecked:** checkout mencatat `terms_version` +
  `consent` (checkbox syarat, kebijakan refund/pembatalan, ringkasan
  arsip/retensi) — semua harus dicentang eksplisit oleh customer (UI Gate 3);
  server menolak checkout tanpa consent lengkap (`VALIDATION_FAILED`).
- **(iv) Bukti bayar:** upload 3 langkah seperti dokumen (§6.7):
  `createPaymentProofUploadUrl` (allowlist MIME: `image/jpeg`, `image/png`,
  `image/webp`, `application/pdf`; maks 5 MB; cek capability billing Owner)
  → client upload langsung ke Storage bucket privat `payment-proofs`
  (path `payment-proofs/<workspace_id>/<subscription_id>/<payment_id>/…`)
  → `completePaymentProofUpload` (verifikasi objek + MIME/signature +
  `size_bytes` → catat `proof_storage_path`). Bukti hanya bisa dibaca
  Owner workspace itu + operator platform (RLS Storage, §4.10). Bukti
  **tidak** masuk cache offline (SECURITY_PRIVACY billing).
- **(v) Satu pembayaran terverifikasi = satu aktivasi:** aktivasi entitlement
  hanya terjadi di langkah 6b, dan hanya sekali (guard: subscription sudah
  `active` → tolak aktivasi kedua `CONFLICT`). Pembayaran kedua untuk invoice
  yang sama ditolak.
- **(vi) Invoice kedaluwarsa:** bila `now > payment_window_ends_at` dan
  invoice masih `pending` → job berkala (atau pengecekan saat dibaca)
  mengubah invoice → `void` (`void_reason='payment_window_expired'`) +
  subscription → `cancelled` + audit. Customer harus membuat checkout baru.
  Bukti yang diunggah setelah void ditolak.
- **(vii) Bukti tidak cocok:** operator menolak dengan alasan terstruktur
  (`amount_mismatch` / `proof_unreadable` / `no_matching_transfer` /
  `duplicate_payment` / `other` + catatan). Customer boleh unggah ulang
  (payment baru, invoice tetap `pending`) selama jendela bayar belum habis.
- **(viii) Rekonsiliasi manual** (`reconcileManualPayment`, §4.9): operator
  dapat menandai invoice lunas berdasarkan mutasi bank **tanpa** bukti
  unggahan customer (mis. customer lupa unggah) — tetap dual-control +
  audit + wajib `bank_reference_note`. Ini padanan manual dari
  `POST /api/billing/reconcile` (BILLING_SPEC §11) — **bukan** Route Handler
  publik; ini Server Action platform-admin.
- **(ix) Tidak ada charge otomatis.** Tidak ada penjadwalan debit, tidak ada
  token pembayaran tersimpan, tidak ada klaim "akan didebit otomatis".

### 4.6 State machine langganan (BILLING_SPEC §6)

**Subscription:** `pending_payment` → `active` (atau `scheduled` bila ada
start mendatang yang disetujui eksplisit — tidak dipakai di MVP manual:
start = saat aktivasi) → `grace_period` (cicilan telat dalam grace) →
`past_due` → `suspended` → `expired` (kontrak habis tanpa renewal) →
`archived` (setelah retensi read-only) / `cancelled` (batal sebelum aktif /
void).

**Invoice:** `draft` → `pending` → `paid` / `failed` / `void` / `overdue` /
`refunded` / `partially_refunded`.

**Installment:** `pending` → `paid` / `failed` / `overdue` / `waived` /
`refunded`.

**Payment (manual):** `pending` → `verified` / `rejected`
(dengan `verification_status` yang sama; lihat §4.4).

**Transisi kunci (manual):**

| Dari | Ke | Pemicu |
|---|---|---|
| (checkout dibuat) | `pending_payment` | `createManualCheckout` |
| `pending_payment` | `active` | 6b: verifikasi + persetujuan dual-control (§4.5) |
| `pending_payment` | `cancelled` | invoice void karena jendela habis / batal oleh customer sebelum bayar |
| `active` | `grace_period` | cicilan jatuh tempo, dalam grace 7 hari (Governance; pasca-MVP) |
| `grace_period` | `active` | cicilan dibayar + terverifikasi |
| `grace_period` | `past_due` | grace 7 hari habis, belum bayar |
| `past_due` | `suspended` | kebijakan penangguhan (setelah `past_due`; data tetap ada) |
| `past_due`/`suspended` | `active` | tunggakan dibayar + terverifikasi |
| `active` | `expired` | `now >= contract_ends_at`, tanpa renewal |
| `expired` | `archived` | retensi read-only (default 12 bln pasca-expiry, menunggu legal review — G1-Q2) |
| `active` | `cancelled` | pembatalan dini oleh Owner + persetujuan operator (refund diproses terpisah; kewajiban cicilan Governance tetap berlaku sampai diputuskan legal) |

**Job terjadwal (desain Gate 2, implementasi Gate 3+):** `billing-lifecycle-job`
(idempotent, jalan berkala — mis. tiap jam): invoice kedaluwarsa → void;
cicilan jatuh tempo → `overdue` + grace; grace habis → `past_due`;
kontrak habis → `expired`; pengingat 30/14/7 hari sebelum akhir kontrak +
pengingat jatuh tempo cicilan (tanpa duplikat — penanda `reminder_sent_at`
per (subscription, jenis, tanggal)). Job ini **tidak** menagih/mendebit
apa pun.

### 4.7 Dual-control verifikasi manual (A5 T-14)

| Langkah | Aktor | Yang dicek | Hasil |
|---|---|---|---|
| Verifikasi (`verifyManualPayment`) | Operator A (scope `billing_verify`) | Bukti terbaca; jumlah = jumlah invoice; mata uang IDR; nomor invoice/referensi cocok dengan mutasi bank; bukan pembayaran duplikat (cek `bank_reference_note` + jumlah + tanggal) | `payment.verification_status='verified'`, `verified_by=A`, `verified_at`; ATAU `rejected` + alasan |
| Persetujuan aktivasi (`approveManualPaymentActivation`) | Operator B (scope `billing_approve`, **B ≠ A**) | Ulangi cek ringkas + pastikan subscription masih `pending_payment` + invoice masih `pending` | Invoice `paid`, subscription `active`, entitlement dibuat, audit, notifikasi |
| Penolakan (`rejectManualPayment`) | Operator A atau B | Alasan terstruktur (§4.5 vii) | Payment `rejected`, invoice tetap `pending`/void, audit, notifikasi |

- Upaya operator yang sama melakukan kedua langkah → `FORBIDDEN`
  (`DUAL_CONTROL_VIOLATION`) + audit.
- Seluruh langkah menulis `subscription_audit_logs` (siapa, kapan, apa,
  `subscription_id`, `invoice_id`, `payment_id`, alasan).
- Bila hanya ada **satu** operator platform (MVP sangat awal), dual-control
  tetap ditegakkan — artinya aktivasi menunggu operator kedua. Bila nobi
  memutuskan satu orang cukup untuk MVP, itu **pengecualian tercatat**
  (lihat **G2-Q2**) — bukan default.

### 4.8 Entitlement & gate akses berbayar

- `module_entitlements` diturunkan dari langganan valid + fitur paket:
  `{ workspace_id, module_key, subscription_id, feature_key, granted_at,
  expires_at }`. Entitlement Candidate dan Governance **independen**
  (satu modul tidak memberi modul lain).
- **Gate di Server Action** (`requireEntitlement`, §0.3): setiap aksi tulis
  operasional (program/agenda/tugas/dokumen/profil terbit) memeriksa:
  (a) `workspace_modules.status='active'` untuk modul itu, DAN
  (b) ada `module_entitlements` aktif untuk `(workspace_id, module_key)`
  dengan `expires_at > now` (atau subscription `active`).
- **Baca vs tulis saat tidak ada entitlement:** baca (dashboard, daftar)
  tetap diizinkan (arsip/read-only); tulis operasional ditolak
  `SUBSCRIPTION_REQUIRED`. Pengecualian: setup wizard 3 langkah + halaman
  billing + baca langganan sendiri — selalu diizinkan Owner.
- **G2-Q1 (keputusan terbuka):** perilaku sebelum pembayaran pertama —
  rekomendasi A7: setup wizard boleh, tulis operasional diblokir sampai
  entitlement aktif. Bila nobi memutuskan masa tenggang (mis. 14 hari
  akses penuh), gate diberi `grace_until` — bukan perubahan skema.
- **Saat `expired`/`suspended`:** tulis berbayar dimatikan sesuai kebijakan;
  akses arsip/export yang diizinkan tetap ada; data tidak dihapus
  (BILLING_SPEC §7).
- **Governance:** tidak ada entitlement Governance di MVP (modul dorman, §3).
  Skema cicilan + entitlement Governance dirancang di sini agar Gate 3/
  pasca-MVP tidak mengubah skema — tetapi tidak ada kode yang mengaktifkan
  Governance di Gate 2.

### 4.9 Aksi billing Gate 2 (kontrak; UI Gate 3)

**Customer (capability `Manage billing` = Owner saja, §2.1):**

| Aksi | Deskripsi |
|---|---|
| `listSubscriptionPlans` | Baca katalog + harga aktif (boleh publik/anon untuk halaman harga; harga tidak tampil di dashboard operasional) |
| `createManualCheckout` | Buat subscription `pending_payment` + invoice `pending` + snapshot harga; idempotency key; consent wajib |
| `getMySubscriptions` | Daftar langganan workspace pemanggil (Owner saja) |
| `getSubscriptionDetails` | Detail satu langganan + invoice + cicilan (Owner saja) |
| `listInvoices` | Daftar invoice satu langganan (Owner saja) |
| `getInstallmentSchedule` | Jadwal cicilan satu langganan (Owner saja) |
| `createPaymentProofUploadUrl` | Signed upload URL bukti bayar (bucket `payment-proofs`) |
| `completePaymentProofUpload` | Verifikasi objek bukti → `subscription_payments` `pending_verification` |
| `submitPaymentProof` | (Pembungkus alur: gabungan dua aksi di atas dari sisi klien — di server tetap dua aksi terpisah seperti dokumen) |
| `requestManualRenewal` | Perpanjang manual: buat checkout baru (paket baru/ekstensi) dari langganan lama |
| `enableAutoRenew` | Catat consent auto-renew Governance (opt-in eksplisit + `terms_version` + harga + cutoff); **tidak** mengaktifkan penagihan otomatis (tidak ada provider) — consent tercatat, eksekusi = pengingat + pembayaran manual |
| `disableAutoRenew` | Cabut consent auto-renew kapan saja sebelum cutoff; tidak membatalkan kontrak berjalan |
| `requestDataExport` | Minta export data workspace (arsip) — diproses manual/terjadwal; audit |
| `cancelManualCheckout` | Batalkan checkout `pending_payment` sebelum bayar (invoice → `void`) |

**Operator platform (scope `platform_admins`, §4.3):**

| Aksi | Deskripsi |
|---|---|
| `listPendingVerifications` | Antrean pembayaran menunggu verifikasi (invoice + bukti + jumlah) |
| `verifyManualPayment` | Langkah 1 dual-control (§4.7) |
| `approveManualPaymentActivation` | Langkah 2 dual-control (§4.7) |
| `rejectManualPayment` | Tolak bukti + alasan (§4.5 vii) |
| `reconcileManualPayment` | Tandai lunas dari mutasi bank tanpa bukti unggahan (§4.5 viii); dual-control; audit |
| `publishPriceVersion` | Terbitkan versi harga baru (harga lama immutable; hanya memengaruhi checkout baru) |
| `recordManualRefund` | Catat refund manual (ke `subscription_refunds` + ubah invoice → `refunded`/`partially_refunded`); audit; tanpa memutar ulang riwayat |

**DITUNDA (bukan Gate 2):** `createCheckout` versi provider,
`POST /api/payments/webhooks/{provider}`, `POST /api/billing/reconcile`
versi provider — ketiganya menunggu provider dipilih (G1-Q1). Nama
`createCheckout` dicadangkan untuk alur provider kelak; alur manual memakai
`createManualCheckout` agar tidak tertukar.

### 4.10 RLS & visibilitas billing

- Customer (Owner workspace) membaca subscriptions/invoices/payments/
  installments **hanya untuk workspace-nya sendiri**; anggota tim tanpa
  capability billing **tidak bisa** membaca info finansial apa pun
  (DATA_MODEL §8).
- `subscription_price_versions` yang `is_published=true` boleh dibaca
  publik (katalog); versi draft hanya operator.
- `subscriptions` + tabel finansial: kolom finansial (`contract_amount`,
  dsb.) tidak bisa di-UPDATE peran aplikasi — perubahan hanya lewat aksi
  server operator + audit (atau `SECURITY DEFINER` untuk transisi status
  yang diaudit).
- `subscription_payments.proof_storage_path` hanya bisa dibaca Owner
  workspace + operator platform (RLS Storage bucket `payment-proofs`,
  prefix `workspace_id/...`).
- `payment_webhook_events` tidak dibuat di Gate 2 (tidak ada provider).
- Semua perubahan billing menulis `subscription_audit_logs` (immutable,
  append-only untuk peran aplikasi) + `subscription_events` (lifecycle).

### 4.11 Refund, pembatalan, retensi (level kontrak)

- Refund = permintaan manual (`subscription_refunds`: `requested_by`,
  `reason`, `amount`, `status` `requested/approved/rejected/processed`,
  `processed_by`, audit). Tidak ada refund otomatis. Kebijakan
  refund/pembatalan/cooling-off/pajak **menunggu legal review** (G1-Q2) —
  Gate 2 merancang alurnya, bukan isi kebijakannya.
- Pembatalan auto-renew ≠ pembatalan kontrak berjalan (§4.6).
- Retensi arsip default 12 bulan pasca-expiry (BILLING_SPEC §9) — **usulan**,
  menunggu legal review. Data tidak pernah dihapus sebagai efek samping
  expiry/suspensi.
- Export data atas permintaan customer (`requestDataExport`) mengikuti
  kewajiban hukum + jadwal backup + audit; jangan janjikan penghapusan
  seketika atas catatan finansial yang wajib disimpan.

---

## 5. Fondasi mesin sinkron offline-first (G1-R18)

> **Status:** desain rinci + daftar endpoint/aksi yang dibutuhkan.
> Implementasi penuh (client SyncEngine + endpoint) adalah Gate 3
> (bersamaan dengan PWA Gate 4 untuk cache shell). Gate 2 menetapkan
> kontrak, skema pendukung, dan strategi konflik — supaya tidak ada
> keputusan sinkron yang diambil ad hoc di Gate 3.

### 5.1 Prinsip

| # | Prinsip | Dasar |
|---|---|---|
| S-1 | **Supabase PostgreSQL = sumber kebenaran.** Salinan lokal adalah cache/salinan kerja perangkat, bukan kebenaran kedua | G1-R18 |
| S-2 | **Auto-sinkron dua arah:** perubahan lokal naik (push) otomatis saat online; perubahan server turun (pull) otomatis | G1-R18 |
| S-3 | **Tidak ada kepercayaan pada client** untuk `workspace_id`/role/actor — endpoint sinkron menegakkan urutan §0.1 yang sama | ADR 0003 |
| S-4 | **Idempotent:** setiap operasi membawa `op_id` (uuid) — pengiriman ulang tidak pernah menduplikasi efek | BILLING_SPEC §12 (pola yang sama) |
| S-5 | **Jangan pernah menimpa diam-diam perubahan server** (SECURITY_PRIVACY §5). Konflik ditandai, bukan disembunyikan | SECURITY_PRIVACY §5 |
| S-6 | **Hanya field berisiko rendah yang boleh offline** (A5 T-11) — lihat §5.7 | Gate 1 §1.7 T-11 |
| S-7 | **Token auth tidak pernah di local storage**; cache lokal dibersihkan saat logout/ganti akun | A5 T-7; SECURITY_PRIVACY §5 |
| S-8 | Sinkronisasi **otomatis Space↔produksi tetap TIDAK ada** (G1-R18 butir (c)). Mesin ini hanya untuk aplikasi produksi (client produksi ↔ Supabase produksi) | G1-R18 |

### 5.2 Arsitektur (tiga lapis)

```
┌─────────────────────────────────────────────────────────┐
│ Perangkat (browser) — Next.js client                    │
│  lib/sync/                                              │
│   • localDb (IndexedDB `kadesa_local`)                  │
│     – mirror domain: tasks, events, programs,           │
│       documents(meta), vision_mission_items,            │
│       candidate_profiles                                │
│     – sync_outbox (antrean mutasi)                      │
│     – sync_state (watermark per tabel, last_synced_at)  │
│   • SyncEngine: amati perubahan lokal → enqueue →       │
│     push saat online → pull → terapkan → tandai status  │
│   • UI: penanda status sinkron per baris +              │
│     "Terakhir disinkronkan …" + tampilan konflik        │
└──────────────────────┬──────────────────────────────────┘
                       │ HTTPS (Server Actions /
                       │  Route Handlers, cookie auth)
┌──────────────────────▼──────────────────────────────────┐
│ Server (Next.js) — app/(sync)/                          │
│  • POST /api/sync/push  (atau Server Action syncPush)   │
│  • GET  /api/sync/pull  (atau Server Action syncPull)   │
│  • syncResolveConflict (Server Action)                  │
│  • getSyncState (Server Action)                         │
│  • Guard §0.1 per operasi + RLS + rate limit (§1.6)     │
└──────────────────────┬──────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────┐
│ Supabase PostgreSQL (sumber kebenaran)                  │
│  • Tabel domain + `version int` per baris (§5.3)        │
│  • sync_operations (idempotensi op_id)                  │
│  • Realtime selektif (workspace yang sedang dibuka)     │
│    sebagai kanal "pull live"; syncPull = rekonsiliasi   │
└─────────────────────────────────────────────────────────┘
```

**Keputusan transport (Gate 2):** push/pull dirancang sebagai **Route
Handlers** (`/api/sync/push`, `/api/sync/pull`) — bukan Server Actions —
karena payload batch + semantik HTTP (status 207 multi-status untuk hasil
per-op, `Retry-After`, ETag/watermark) lebih cocok di Route Handler.
`syncResolveConflict` dan `getSyncState` dirancang sebagai Server Actions.
Keputusan ini dicatat sebagai desain; implementasi Gate 3 mengikuti
(API_CONTRACT §1 mengizinkan Route Handlers untuk integrasi eksternal/
alur khusus — sinkron batch termasuk kategori ini).

**Realtime:** Supabase Realtime selektif — hanya perubahan data workspace
yang sedang dibuka (ADR 0007). Realtime adalah **pemberitahuan** ("ada
perubahan, lakukan pull"), bukan pengiriman data lengkap; `syncPull`
tetap sumber rekonsiliasi. Tanpa push notification di MVP (ADR 0007).

### 5.3 Skema pendukung sinkron (migrasi Gate 2)

Tambahan pada tabel domain (`tasks`, `events`, `programs`, `documents`,
`vision_mission_items`, `candidate_profiles`) — lihat file migrasi:

| Kolom | Arti |
|---|---|
| `version int NOT NULL DEFAULT 1` | Naik +1 setiap mutasi server. Dipakai optimistic concurrency (client mengirim `base_version`; server menolak bila berbeda) |
| `updated_at timestamptz` | Sudah ada (DATA_MODEL §1) — dipakai sebagai watermark pull + penanda LWW |
| `deleted_at timestamptz` (sudah ada untuk program/event/task/document — G1 K-2) | Tombstone: pull menyertakan baris yang dibatalkan/diarsipkan/dihapus lunak supaya klien bisa mencerminkan statusnya |

**Tabel baru `sync_operations`** (idempotensi server):

| Kolom | Arti |
|---|---|
| `id uuid PK` | |
| `workspace_id uuid FK` | tenant scope |
| `op_id uuid` | idempotency key dari client; unik `(workspace_id, op_id)` |
| `user_id uuid` | aktor |
| `entity_type text` | `task` / `event` / `program` / `document_meta` / `vision_mission_item` / `candidate_profile` |
| `entity_id uuid nullable` | id server (bila sudah ada) |
| `operation text` | `create` / `update` / `change_status` / `cancel` / `archive` |
| `result text` | `applied` / `conflicted` / `rejected` |
| `result_detail jsonb` | allowlist (mis. `server_version`, `reason`) |
| `created_at timestamptz` | |

**Tabel baru `sync_conflicts`** (jejak konflik yang belum selesai):

| Kolom | Arti |
|---|---|
| `id uuid PK` | |
| `workspace_id uuid FK` | |
| `entity_type text`, `entity_id uuid` | baris yang berkonflik |
| `client_payload jsonb` | payload client (allowlist field) |
| `server_version int` | versi server saat konflik |
| `status text` | `open` / `resolved_keep_server` / `resolved_keep_client` / `resolved_merged` |
| `resolved_by uuid nullable`, `resolved_at timestamptz nullable` | |
| `created_at timestamptz` | |

RLS: kedua tabel hanya anggota aktif workspace itu; tulis server-only
(klien tidak pernah menulis langsung — hanya lewat endpoint sinkron).

### 5.4 Arah naik (push) — outbox

1. **Mutasi lokal** (saat offline maupun online): tulis ke `localDb` mirror
   + satu baris `sync_outbox`:
   `{ op_id, entity_type, entity_local_id, entity_server_id?, operation,
   payload, base_version, status: 'pending', attempts: 0, created_at }`.
   `op_id` dibuat sekali di perangkat dan **tidak pernah berubah** saat
   retry (idempotensi).
2. **Trigger push:** online kembali / interval (mis. tiap 30 detik bila ada
   outbox pending) / manual ("Sinkronkan sekarang") / sebelum logout
   (best-effort; logout tetap jalan bila push gagal — outbox ikut terhapus
   bersama cache lokal, lihat §5.7 butir 3 — *keputusan: outbox yang belum
   terkirim saat logout dianggap dibuang dengan peringatan eksplisit ke user
   bila ada perubahan belum tersinkron; G2-Q12*).
3. **Batch:** `POST /api/sync/push` membawa `{ workspace_id? — TIDAK,
   workspace di-resolve server dari sesi (§0.1); ops: Op[] }`, maks 50
   op/batch. Server memproses **per op secara independen** dan mengembalikan
   hasil per op (status 207 multi-status):
   `{ results: [{ op_id, status: 'applied'|'conflicted'|'rejected',
   server_id?, server_version?, reason? }] }`.
4. **Pemrosesan per op (server):**
   a. Cek `sync_operations` — bila `op_id` sudah ada → kembalikan hasil
      tersimpan (idempotent, tanpa efek ganda).
   b. Guard §0.1 (membership + kapabilitas + modul + entitlement) per op.
   c. Validasi Zod payload (skema sama dengan Server Action setara —
      mis. op `change_status` pada task memakai skema `changeTaskStatus`).
   d. Optimistic concurrency: bandingkan `base_version` dengan
      `version` server saat ini.
      - Sama → terapkan (transaksi: mutasi domain + `version+1` +
        `task_status_history` bila status + `sync_operations` hasil
        `applied`).
      - Beda → **konflik** (lihat §5.5); tidak ada penimpaan diam-diam.
   e. Tulis `sync_operations` (hasil) — selalu, termasuk `rejected`/
      `conflicted`, supaya retry tidak mengulang efek.
5. **Klien** menandai outbox: `applied` → hapus dari outbox + tandai baris
   lokal `synced`; `conflicted` → tandai baris `conflicted` + tampilkan di
   UI konflik; `rejected` → tandai `error` + alasan (mis. kapabilitas
   dicabut saat offline — user harus login ulang/refresh peran).
6. **Urutan dalam batch:** op diproses dalam urutan `created_at` client;
   op yang bergantung pada op lain dalam batch yang sama (mis. buat program
   lalu buat tugas di program itu) memakai `entity_local_id` → server
   memetakan local id ke server id dalam batch yang sama (peta
   `local_id → server_id` dikembalikan di respons).

### 5.5 Arah turun (pull) — watermark

1. **Permintaan:** `GET /api/sync/pull?since=<watermark>&limit=200` atau
   Server Action `syncPull({ since, limit })`. `since` = watermark
   `{ updated_at, id }` terakhir yang diterima klien (per workspace;
   watermark global per workspace cukup di MVP — satu cursor, bukan
   per tabel — karena semua tabel punya `updated_at`; lihat catatan di
   file protokol).
2. **Respons:** `{ changes: [{ entity_type, entity_id, operation:
   'upsert'|'tombstone', data?, version, updated_at }], watermark_baru,
   has_more }`. `tombstone` untuk baris yang dibatalkan/diarsipkan/
   dihapus lunak (klien mencerminkan status, bukan menghapus paksa —
   kecuali `deleteDocument`/`deleteVisionMissionItem` yang memang hard
   delete → tombstone `deleted`).
3. **Penerapan klien:** upsert ke mirror lokal; bila baris lokal punya
   outbox pending untuk entitas yang sama → **jangan timpa**; tandai
   konflik potensial dan biarkan push menyelesaikan dulu (last-writer
   lokal menunggu giliran). Bila tidak ada outbox → timpa dengan data
   server.
4. **Pull awal (first sync):** `since=null` → server kirim seluruh baris
   workspace (paginasi `limit` 200 + `has_more`); klien membangun mirror
   + watermark.
5. **Realtime sebagai pemicu:** event Realtime workspace → SyncEngine
   memanggil `syncPull` (debounce ~2 detik) — bukan menerapkan payload
   Realtime mentah ke mirror (payload Realtime tidak dipercaya sebagai
   kebenaran; pull yang berwenang).

### 5.6 Resolusi konflik

**Klasifikasi konflik (saat push, `base_version` ≠ `version` server):**

| Jenis perubahan | Strategi default | Alasan |
|---|---|---|
| Field konten (judul, deskripsi, catatan) pada task/event/program | **Field-level last-write-wins (LWW)** berdasarkan `updated_at` server vs client — field yang diubah client dan TIDAK diubah server sejak `base_version` diterapkan; field yang diubah kedua belah pihak → server menang + konflik tercatat | Menghindari kehilangan edit sepihak; server tetap otoritatif |
| Perubahan **status** (mesin status §0.5) | **Server menang.** Transisi client dari `base_version` yang sudah kedaluwarsa ditolak → konflik `open` | Mesin status ditegakkan server; status tidak boleh "mundur" karena klien offline |
| `assignTask` / penugasan | **Server menang** (penugasan adalah keputusan otorisasi) | Assignee bisa berubah saat klien offline |
| Publikasi profil/visi-misi (`publish*`) | **Server menang;** publikasi offline **tidak diizinkan** — aksi publish hanya saat online (tidak masuk outbox) | Publish adalah kapabilitas T-1; tidak boleh antre offline |
| Upload dokumen | **Tidak ada konflik konten** — file diunggah via signed URL saat online; metadata offline hanya draf lokal (tidak masuk outbox sampai file terunggah) | File tidak disinkronkan offline |
| Penghapusan (cancel/archive) | **Server menang** bila server sudah mengubah status; bila server belum berubah → terapkan cancel/archive client | Cancel/archive idempotent dan aman |

**Penyelesaian oleh user (`syncResolveConflict`, Server Action):**

- Input: `{ conflict_id, resolution: 'keep_server' | 'keep_client' |
  'merged', merged_payload? }` (untuk `merged`, payload harus lolos
  validasi Zod yang sama; `keep_client` hanya diizinkan untuk field konten
  — **tidak** untuk status/publikasi/penugasan).
- Server: guard §0.1 → terapkan resolusi (transaksi + `version+1` +
  `sync_conflicts.status='resolved_*'`) + audit bila menyangkut status.
- UI konflik (Gate 3): daftar konflik per workspace — tampilkan nilai
  server vs nilai lokal berdampingan, tombol "Pakai server" / "Pakai
  milikku" (bila diizinkan) / "Gabung" (bila field berbeda). Konflik yang
  belum selesai TIDAK memblokir sinkronisasi baris lain.
- Konflik yang tidak diselesaikan dalam 30 hari → tetap `open` (tidak ada
  penghapusan otomatis; ditinjau operator bila perlu).

### 5.7 Batas offline (A5 T-11) & keamanan

| Data | Offline? | Alasan |
|---|---|---|
| Tugas, agenda, program (field konten + status) | ✅ Ya | Risiko rendah; inti kerja lapangan |
| Visi/misi, profil calon (draf) | ✅ Ya (draf saja) | Publikasi tetap online-only (§5.6) |
| Metadata dokumen (judul, kategori) | ✅ Ya (metadata saja) | Isi file TIDAK offline |
| Isi file dokumen privat | ❌ Tidak | `cache: 'no-store'`; baca via signed URL saat online |
| Data billing/finansial (langganan, invoice, bukti bayar) | ❌ Tidak | Tidak masuk cache offline; halaman billing online-only |
| Audit log, notifikasi (riwayat) | ❌ Tidak (notifikasi: hanya badge count? — **tidak**; badge dihitung server saat online) | Audit append-only server; tidak ada salinan lokal |
| Kontak warga (`resident_contacts`) | ❌ Tidak ada — fitur gated, tabel tidak dibuat | SECURITY_PRIVACY §2; G1-Q15 |
| Token/sesi auth | ❌ Tidak pernah di localStorage/IndexedDB | A5 T-7 |
| Daftar anggota + peran | ✅ Ya (read-only, untuk menampilkan assignee/PIC) | Risiko rendah; peran TIDAK dipercaya dari cache — guard selalu server-side |

**Aturan tambahan:**

1. Saat logout/ganti akun: **hapus seluruh `kadesa_local`** (mirror +
   outbox + watermark). Bila ada outbox pending → tampilkan peringatan
   "Ada N perubahan belum tersinkron yang akan hilang" + tombol
   "Sinkronkan dulu" (best-effort) / "Tetap keluar" (G2-Q12).
2. Saat sesi kedaluwarsa saat offline: outbox tetap tersimpan; push
   berikutnya memicu refresh sesi dulu; bila refresh gagal → user login
   ulang, outbox dipertahankan (terikat `user_id` + `workspace_id` di
   IndexedDB, bukan di cookie).
3. **Enkripsi lokal:** di MVP tidak ada enkripsi IndexedDB (field yang
   disimpan sudah risiko rendah). Bila legal review meminta, enkripsi
   per-perangkat ditambahkan pasca-MVP — dicatat sebagai tindak lanjut
   G1-Q2, bukan blocker desain.
4. **Penanda status sinkron (UI, Gate 3):** tiap baris menampilkan
   `synced` / `pending` / `conflicted` / `error`; header menampilkan
   "Terakhir disinkronkan HH:MM" + jumlah pending/konflik
   (SECURITY_PRIVACY §5).

### 5.8 Endpoint/aksi sinkron yang dibutuhkan (daftar final)

| # | Nama | Bentuk | Gate | Deskripsi |
|---|---|---|---|---|
| 1 | `POST /api/sync/push` | Route Handler | 3 | Terima batch op (maks 50); proses per op; kembalikan hasil per op (207). Guard §0.1 + Zod per op + idempotensi `op_id` |
| 2 | `GET /api/sync/pull` | Route Handler | 3 | Watermark `since` + `limit`; kembalikan changes + watermark baru + `has_more` |
| 3 | `syncResolveConflict` | Server Action | 3 | Selesaikan satu konflik (`keep_server`/`keep_client`/`merged`) |
| 4 | `getSyncState` | Server Action | 3 | `{ last_synced_at, pending_count, conflict_count, per_table watermark }` untuk header/status UI |
| 5 | `getSyncConflicts` | Server Action | 3 | Daftar konflik `open` per workspace (paginasi) |
| — | SyncEngine (client) | `lib/sync/*` | 3 | Outbox, localDb (IndexedDB), trigger online/interval, penerapan pull, UI status |
| — | `sync_operations`, `sync_conflicts` | Migrasi Gate 2 | **2** | Skema pendukung (§5.3) + kolom `version` di tabel domain |
| — | Realtime selektif | Supabase Realtime | 3 | Kanal per workspace aktif; pemicu pull (bukan sumber kebenaran) |

**Yang TIDAK disinkronkan otomatis:** data Space (G1-R18 butir (c));
file dokumen; data billing; audit log.

---

## 6. Inventaris Server Actions fondasi Gate 2

### 6.1 Aturan penamaan & cakupan

- **Nama kanonik = API_CONTRACT §4** (camelCase): `createTask`,
  `changeTaskStatus`, dst. Nama prototipe Space (`addTask`, `setTaskStatus`,
  dst.) adalah internal Space dan **tidak dibawa** ke produksi.
  Pemetaan lengkap Space → kanonik: Lampiran B.
- **Server Actions + Zod adalah satu-satunya jalur mutasi.** Route Handlers
  hanya untuk: `GET /api/health`, alur upload bertanda tangan (bagian dari
  aksi dokumen/bukti bayar — URL dibuat lewat Server Action, upload-nya
  langsung ke Storage), sinkron batch (§5.8), dan (pasca-MVP) webhook
  provider.
- **Baca awal via Server Components** (bukan Server Action): `getDashboard`
  adalah komposisi read (D-5) — diimplementasikan sebagai query
  Server Component, bukan aksi mutasi; dicantumkan di §6.2 sebagai operasi
  baca agar tidak hilang dari inventaris.
- Setiap aksi di bawah mencantumkan: **kapabilitas** (§2.1), **input Zod
  ringkas**, **guard tambahan**, **audit**. Skema Zod lengkap untuk aksi
  kritis: §6.9. Skema lain mengikuti pola yang sama (tipe di bawah adalah
  kontrak, bukan kode final).

### 6.2 Operasi baca (Server Components / query, bukan mutasi)

| Operasi | Siapa | Catatan |
|---|---|---|
| `getDashboard` | Semua peran aktif (D-5: komposisi read) | KPI dari data + tautan terfilter; agregat dihitung server; daftar baris di-scope peran (`assigned`/`limited`, §2.2). Tanpa persen gabungan; donut tengah = angka jumlah |
| `getWorkspace` | Anggota aktif | §2.3 |
| `getCandidateProfile` | Anggota aktif | Draf + status publikasi; pratinjau berlabel "BUKAN HALAMAN PUBLIK" |
| `listVisionMissionItems` | Anggota aktif | Urutan `sort_order`; status per baris |
| `listPrograms` | Anggota aktif (Member: hanya program terkait tugasnya? — **keputusan:** Member boleh membaca daftar program workspace — program adalah rencana kerja bersama; yang dibatasi adalah *tulis* dan *detail tugas* orang lain. Lihat G2-Q13) | Filter default "Semua kecuali Diarsipkan"; 8 kategori kanonik |
| `listEvents` | Anggota aktif; Member: hanya event miliknya/peserta (§2.2.1) | Filter Hari ini/Mendatang/Lalu/Semua |
| `listTasks` | Anggota aktif; Member: hanya tugasnya (§2.2.1) | Filter status/prioritas/assignee/due; cursor pagination |
| `listDocuments` | Anggota aktif; scoping visibilitas (§2.2.2) | 6 kategori kanonik; visibilitas default `private` |
| `getOperationalSummary` | Semua peran (agregat; Member: agregat workspace, tanpa rincian baris orang lain) | Agregat + ringkasan teks template; tanpa metrik karangan |
| `listNotifications` | Penerima sendiri saja | Badge = count `read_at IS NULL` (G1-R13) |
| `getAuditLogs` | Owner/Admin/Auditor | Append-only; cursor pagination; metadata allowlist |
| `listMembers` / `listInvitations` | §2.4 | |
| `listWorkspaceModules` / `getModuleCatalog` | §3.4 | |
| `getMySubscriptions` / `getSubscriptionDetails` / `listInvoices` / `getInstallmentSchedule` | Owner saja (§4.9) | Tanpa angka finansial ke peran lain |
| `getSyncState` / `getSyncConflicts` | Anggota aktif (§5.8) | Gate 3 |
| `GET /api/health` | Publik | §9 |

### 6.3 Profil calon & visi-misi (S05, S06)

| Aksi | Kapabilitas | Input (Zod ringkas) | Guard / audit |
|---|---|---|---|
| `updateCandidateProfile` | Edit public profile (Owner/Admin/Editor) | `{ public_name: 3–80, biography: 20–500, public_email?: max 100, public_phone?: 9–15 digit, public_slug?: slug }` — riwayat singkat = paragraf ke-2 `biography` (T-4); `slug_is_manual` bila slug diubah manual (T-5) | Edit profil **published** → status kembali `draft` (hanya profil itu); audit `profile_updated` |
| `publishCandidateProfile` | **Publish** (Owner/Admin — T-1) | `{ workspace_id? — TIDAK, dari sesi; confirm: true }` | Tolak bila `public_name`/`biography` kosong atau tidak lolos validasi; set `publication_status='published'`, `published_at=now`; audit `profile_published` |
| `upsertVisionMissionItem` | Edit public profile | Visi: `{ kind:'vision', title:'Visi', body: 20–280 }`; Misi: `{ kind:'mission', title: 3–80, body: 10–500 }`. Satu visi per workspace (partial unique index, T-2) | Edit butir published → butir itu kembali `draft`; audit |
| `publishVisionMissionItem` | **Publish** (Owner/Admin) | `{ item_id, scope: 'item' \| 'section' }` | Terbit visi kosong ditolak; simpan draf kosong diizinkan + peringatan; set `published_at`; audit `vision_mission_published` |
| `reorderVisionMissionItems` | Edit public profile | `{ item_id, direction: 'up' \| 'down' }` (naik/turun, tanpa drag) | `sort_order` dihitung ulang server (transaksi); butir pertama/terakhir tidak bisa naik/turun lebih jauh (`VALIDATION_FAILED`) |
| `deleteVisionMissionItem` | Edit public profile | `{ item_id }` | **Guard minimal 1 misi:** tolak hapus misi terakhir (`CONFLICT`); hapus visi → boleh (visi bisa dibuat ulang); hard delete diizinkan di sini (G1-R12); audit `vision_mission_deleted` |

`photo_path`: kolom dipertahankan nullable, **tanpa UI upload di MVP**
(G1-R03). Bila kelak ada foto: signed-URL seperti dokumen + moderasi.

### 6.4 Program (S07, S08)

| Aksi | Kapabilitas | Input (Zod ringkas) | Guard / audit |
|---|---|---|---|
| `createProgram` | Manage programs (Owner/Admin/Editor/Coordinator) | `{ title: 3–120, description?: max 5000, category: enum 8, owner_user_id?: anggota aktif, start_date?: date, end_date?: date }` | `end_date >= start_date` bila keduanya ada; status awal `idea`; `is_seed=false` (produksi tanpa seed) |
| `updateProgram` | Manage programs | `{ program_id, ...field yang sama (parsial) }` | Tidak boleh ubah `workspace_id`; status tidak diubah lewat sini (pakai `changeProgramStatus` — lihat di bawah) |
| `changeProgramStatus` | Manage programs | `{ program_id, to_status: enum program }` | **Aksi baru Gate 2** (menutup R-12: transisi status program tidak ada di API_CONTRACT §4). Transisi legal §0.5; `archived` terminal untuk tulis; audit |
| `archiveProgram` | Manage programs | `{ program_id }` | = `changeProgramStatus(→archived)`; dipertahankan sebagai nama kanonik (API_CONTRACT §4) karena UI "Arsipkan" memanggilnya langsung; hapus = arsip, bukan hard delete (G1-R12); audit |

Progres program = selesai ÷ bukan-dibatalkan (dihitung server dari tasks).

### 6.5 Agenda (S09–S11)

| Aksi | Kapabilitas | Input (Zod ringkas) | Guard / audit |
|---|---|---|---|
| `createEvent` | Manage agenda (Owner/Admin/Editor/Coordinator) | `{ title: 3–120, description?: max 5000, location_text?: max 200, starts_at: timestamptz, ends_at: timestamptz, owner_user_id?: anggota aktif (nullable — T-7), program_id?: nullable (G1-R06), participants?: user_id[] anggota aktif }` | `ends_at > starts_at`; bentrok jadwal = **peringatan, bukan blokir** (kembalikan `warning: 'schedule_conflict'` di data, tetap buat); `notes`/`participants` disimpan (T-8) |
| `updateEvent` | Manage agenda | `{ event_id, ...parsial }` | Sama; `owner_user_id` boleh jadi `null` (agenda tanpa PIC nyata) |
| `cancelEvent` | Manage agenda | `{ event_id, reason?: max 500 }` | Status → `cancelled`; hapus = batal, bukan hard delete (G1-R12); audit |
| `recordEventOutcome` | Manage agenda; Member: hanya bila `owner_user_id = dirinya` (§2.2.1) | `{ event_id, outcome_notes: 1–5000, follow_up_task?: { title, assignee } }` | **Satu-satunya jalan ke `completed`**; `completed` langsung via `updateEvent` ditolak; bila `follow_up_task` ada → buat tugas (transaksi yang sama); audit |
| `changeEventStatus` | Manage agenda | `{ event_id, to_status: planned/confirmed/completed/cancelled }` | Transisi legal §0.5; `to_status='completed'` ditolak di sini (wajib `recordEventOutcome`); nama ini menggantikan `setEventStatus` Space |

### 6.6 Tugas (S12, S13)

| Aksi | Kapabilitas | Input (Zod ringkas) | Guard / audit |
|---|---|---|---|
| `createTask` | Manage tasks (Owner/Admin/Editor/Coordinator; Member: hanya untuk dirinya — §2.2.1) | `{ title: 3–120, description?: max 5000, priority: low/normal/high/urgent, assignee_user_id?: anggota aktif, due_at?: timestamptz, program_id?: nullable, event_id?: nullable }` | `assignee` harus anggota **Aktif**; Member: `assignee_user_id` harus = dirinya; `due_at` valid |
| `updateTask` | Manage tasks; Member: hanya tugasnya | `{ task_id, ...parsial }` | Status tidak diubah lewat sini (pakai `changeTaskStatus`); `assignee` hanya ke anggota aktif |
| `changeTaskStatus` | Manage tasks; Member: hanya tugasnya | `{ task_id, to_status: todo/in_progress/blocked/done/cancelled, note?: max 500 }` | Mesin status §0.5; **setiap transisi** tulis `task_status_history` (`from_status`, `to_status`, `changed_by`, `changed_at`); hapus = `→cancelled` (G1-R12); "tepat waktu" dihitung dari history, bukan dari aksi ini |
| `assignTask` | Manage tasks (Owner/Admin/Editor/Coordinator — Member TIDAK boleh) | `{ task_id, assignee_user_id: anggota aktif }` | Penugasan menulis audit (`task_assigned`); assignee yang `suspended` ditolak |
| `unassignTask` | Manage tasks | `{ task_id }` | = `assignTask` dengan `assignee=null`? — **diputuskan: aksi terpisah** `unassignTask` agar audit eksplisit (`task_unassigned`); bukan bagian API_CONTRACT §4, tambahan Gate 2 yang dicatat di sini |

### 6.7 Dokumen (S15) — alur upload 3 langkah

| Aksi | Kapabilitas | Input (Zod ringkas) | Guard / audit |
|---|---|---|---|
| `createDocumentUploadUrl` | Manage documents (`limited` §2.2.2) | `{ title: 3–120, category: enum 6, visibility: private/team (public DITOLAK — G1-R08), mime_type: allowlist, size_bytes: <= maks }` | Allowlist MIME: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `application/vnd.ms-excel`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `text/plain`, `text/csv` (daftar final dikonfirmasi Gate 2; arsip `zip` **tidak** diizinkan di MVP). Ukuran maks 10 MB/file. Kembalikan signed upload URL bucket privat + `storage_path` (`documents/<workspace_id>/<doc_id>/…`) |
| `completeDocumentUpload` | Manage documents (uploader yang sama) | `{ document_id, storage_path, size_bytes, file_hash?: sha256 }` | Verifikasi objek ada di Storage + MIME/signature cocok + ukuran cocok → catat metadata (`mime_type`, `size_bytes`, `file_hash` (T-8), `note?`); bila tidak cocok → hapus objek + `VALIDATION_FAILED`; audit `document_uploaded` |
| `updateDocumentMetadata` | Manage documents (`limited` §2.2.2) | `{ document_id, title?, category?, visibility?, note? }` | `visibility → public` ditolak; pemilik/orang lain mengikuti §2.2.2; audit |
| `deleteDocument` | Manage documents; pemilik dokumen boleh hapus miliknya | `{ document_id, confirm: true }` | **Hard delete diizinkan di sini** (G1-R12) — hapus objek Storage + baris metadata (transaksi); audit `document_deleted` (metadata allowlist: id, judul, kategori — tanpa isi file) |
| `getDocumentDownloadUrl` | Anggota aktif (scoping visibilitas) | `{ document_id }` | Signed URL berjangka pendek (mis. 15 menit); **tanpa URL publik langsung**; baca lewat signed URL + cek keanggotaan |

**Bucket Storage:** `documents` (privat, prefix `workspace_id/...`),
`payment-proofs` (privat, §4.5 iv). RLS Storage: akses hanya via signed URL
+ cek keanggotaan server-side. Upload MIME palsu (ekstensi vs signature
tidak cocok) ditolak di `completeDocumentUpload` + diuji di Gate 2 (R-7).

### 6.8 Laporan, notifikasi, pengaturan, audit

| Aksi | Kapabilitas | Input (Zod ringkas) | Guard / audit |
|---|---|---|---|
| `exportOperationalReport` | Export reports (Owner/Admin/Editor/Auditor; Coordinator `limited` scope own; Member TIDAK BOLEH) | `{ scope: 'workspace' \| 'own', range: { from, to } (preset default menunggu G1-Q7: 7 atau 30 hari), sections: [...] }` | CSV per bagian + ringkasan `.txt`; BOM + CRLF + RFC 4180; label asal data + modal pratinjau (nama file + jumlah baris — UI Gate 3); **audit setiap export** (`report_exported`, metadata: scope, range, sections, row count); tanpa persen gabungan |
| `listNotifications` | Penerima sendiri | `{ cursor?, limit }` | Hanya `recipient_user_id = pemanggil` |
| `markNotificationRead` | Penerima sendiri | `{ notification_id }` | Set `read_at=now` (idempotent — sudah dibaca → tetap ok) |
| `markAllNotificationsRead` | Penerima sendiri | `{}` | Set semua `read_at IS NULL` milik pemanggil |
| `updateWorkspaceSettings` | Manage workspace (Owner/Admin) | §2.3 | Audit `workspace_settings_updated` |
| `transferWorkspaceOwnership` | Owner saja | §2.5 | Konfirmasi + transaksi atomik + audit + notifikasi |
| `getAuditLogs` | Owner/Admin/Auditor | `{ cursor?, limit, filter?: { action?, actor? } }` | Append-only; baca saja |
| `updateMemberRole` / `suspendMember` / `reactivateMember` / `inviteMember` / `revokeInvitation` / `acceptInvitation` | §2.4 | §2.4 | Audit peran/keanggotaan selalu |
| `listWorkspaceModules` / `getModuleCatalog` | §3.4 | — | Governance selalu `locked` |
| `updateNotificationPrefs` | Manage workspace | `{ prefs: allowlist jsonb }` | Bagian dari `updateWorkspaceSettings` (G1-R07); dipisah sebagai aksi bila UI butuh — **diputuskan: tetap satu aksi** `updateWorkspaceSettings` |

**Notifikasi dibuat server-side** (bukan oleh client): undangan, penugasan
tugas, perubahan peran, suspensi, pengingat billing, hasil verifikasi
pembayaran, transfer kepemilikan. Badge lonceng = count `read_at IS NULL`
(G1-R13). Tanpa push di MVP (ADR 0007).

### 6.9 Skema Zod — contoh kanonik (aksi kritis)

Skema di bawah adalah **kontrak** (nama field + aturan). Implementasi
menulisnya sebagai `z.object(...)` di `lib/validation/*.ts` dengan Zod
server sebagai sumber kebenaran (client memakai skema yang sama bila
memungkinkan, tapi server selalu validasi ulang).

```ts
// createTask
CreateTaskSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(5000).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  assignee_user_id: z.string().uuid().optional(),
  due_at: z.string().datetime({ offset: true }).optional(),
  program_id: z.string().uuid().optional(),
  event_id: z.string().uuid().optional(),
});
// changeTaskStatus
ChangeTaskStatusSchema = z.object({
  task_id: z.string().uuid(),
  to_status: z.enum(['todo', 'in_progress', 'blocked', 'done', 'cancelled']),
  note: z.string().trim().max(500).optional(),
});
// createEvent
CreateEventSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(5000).optional(),
  location_text: z.string().trim().max(200).optional(),
  starts_at: z.string().datetime({ offset: true }),
  ends_at: z.string().datetime({ offset: true }),
  owner_user_id: z.string().uuid().nullable().optional(),
  program_id: z.string().uuid().nullable().optional(),
  participants: z.array(z.string().uuid()).max(50).default([]),
}).refine(v => v.ends_at > v.starts_at, { message: 'ends_at harus setelah starts_at' });
// inviteMember
InviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(100),
  role: z.enum(['admin', 'editor', 'coordinator', 'member', 'auditor']), // BUKAN owner
});
// createManualCheckout
CreateManualCheckoutSchema = z.object({
  module_type: z.enum(['candidate', 'village_governance']),
  plan_id: z.string().uuid(),
  billing_frequency: z.enum(['upfront', 'installment']),
  accepted_terms_version: z.string().min(1).max(50),
  consents: z.object({
    terms: z.literal(true),
    refund_policy: z.literal(true),
    retention_summary: z.literal(true),
    // auto_renew_consent: TERPISAH — tidak di sini (BILLING_SPEC §8)
  }),
  idempotency_key: z.string().uuid(),
});
// submitPaymentProof — bukti (langkah 3, setelah upload)
CompletePaymentProofUploadSchema = z.object({
  payment_id: z.string().uuid(),
  storage_path: z.string().min(1).max(500),
  size_bytes: z.number().int().positive().max(5 * 1024 * 1024),
  bank_reference_note: z.string().trim().max(200).optional(),
});
// syncPush op (satu operasi dalam batch — lihat file protokol)
SyncOpSchema = z.object({
  op_id: z.string().uuid(),
  entity_type: z.enum(['task', 'event', 'program', 'document_meta',
                        'vision_mission_item', 'candidate_profile']),
  entity_local_id: z.string().min(1).max(100),
  entity_server_id: z.string().uuid().optional(),
  operation: z.enum(['create', 'update', 'change_status', 'cancel', 'archive']),
  base_version: z.number().int().positive(),
  payload: z.record(z.unknown()), // divalidasi ulang dengan skema aksi setara (§5.4)
});
```

**Aturan Zod lintas aksi:**

- `workspace_id` **tidak pernah** jadi field input (kecuali `requestDataExport`
  yang menerimanya sebagai path/slug yang kemudian dicocokkan dengan
  membership server — dan tetap di-resolve ulang server-side).
- `actor_id` / `role` / `owner` / `harga` / `status langganan` tidak pernah
  jadi field input.
- `z.string().uuid()` untuk semua id; `z.string().datetime({ offset: true })`
  untuk timestamptz.
- Pesan error Zod berbahasa Indonesia (fieldErrors per field).

### 6.10 Ringkasan hitungan aksi fondasi Gate 2

| Domain | Aksi (Server Action) | Route Handler |
|---|---|---|
| Auth (§1.3) | 11 (signUp, signIn, signOut, requestPasswordReset, resetPassword, resendVerificationEmail, acceptInvitation, revokeAllSessions, enableMfa, verifyMfa, disableMfa) | — |
| Workspace & membership (§2) | 11 (createWorkspace, getWorkspace*, updateWorkspaceSettings, transferWorkspaceOwnership, inviteMember, listMembers, listInvitations, revokeInvitation, updateMemberRole, suspendMember, reactivateMember) | — |
| Profil & visi-misi (§6.3) | 6 | — |
| Program (§6.4) | 4 | — |
| Agenda (§6.5) | 5 | — |
| Tugas (§6.6) | 5 | — |
| Dokumen (§6.7) | 5 | — |
| Laporan/notifikasi/pengaturan (§6.8) | 5 (exportOperationalReport, listNotifications, markNotificationRead, markAllNotificationsRead, getAuditLogs) | — |
| Module registry (§3.4) | 2 (listWorkspaceModules, getModuleCatalog) | — |
| Billing manual (§4.9) | 13 customer + 7 operator = 20 | — |
| Sinkron (§5.8) | 3 (syncResolveConflict, getSyncState, getSyncConflicts) | 2 (POST /api/sync/push, GET /api/sync/pull) |
| Health (§9) | — | 1 (GET /api/health) |
| **Total** | **~77 aksi** | **3 route** |

\* `getWorkspace` adalah operasi baca (Server Component), dihitung di sini
agar inventaris lengkap. Aksi demo Space **tidak** dihitung (tidak ada di
produksi). Aksi billing provider **tidak** dihitung (ditunda).

---

## 7. RLS — kebijakan tertulis per tabel (A5 T-9)

RLS aktif di **semua** tabel tenant. SQL lengkap + daftar policy per tabel
ada di `gate2-backend-migrations.md` (migrasi 0004). Ringkasan intent di
bawah ini adalah kontrak yang diuji di Gate 2/5.

| Tabel | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `modules` | Publik (katalog) | Server-only (platform admin) |
| `workspace_modules` | Anggota aktif | Hanya Owner ubah (via aksi server); tulis langsung peran aplikasi ditolak |
| `module_audit_events` | Anggota aktif | Server-only tulis |
| `platform_admins` | Server-only (tidak bisa dibaca peran aplikasi) | Server-only (seed manual; tanpa aksi aplikasi) |
| `profiles` | Diri sendiri + anggota workspace yang sama | Diri sendiri (field profilnya); `avatar_path` mengikuti G1-R03 (tanpa upload MVP) |
| `workspaces` | Anggota aktif | Owner saja update (via aksi); delete: tidak ada (G1-R09) |
| `memberships` | Anggota aktif | Owner/Admin ubah (via aksi); Owner tidak dapat dihapus/dinonaktifkan; INSERT hanya via `acceptInvitation`/transaksi server |
| `invitations` | Owner/Admin | Owner/Admin (via aksi); **`token_hash` tidak boleh di-SELECT peran aplikasi** (A5 T-9) — policy terpisah: kolom `token_hash` hanya bisa dibaca fungsi `SECURITY DEFINER` verifikasi undangan |
| `candidate_profiles` | Anggota aktif; publik hanya bila `published` **dan** S20 ada (S20 ditunda → praktis anggota saja) | Sesuai kapabilitas Edit/Publish (§2.1) |
| `vision_mission_items` | Anggota aktif; publik hanya bila `published` dan S20 ada | Sesuai kapabilitas Edit/Publish |
| `programs` / `events` / `tasks` | Anggota aktif (Member: scoping §2.2.1 ditegakkan di lapisan aplikasi; RLS memastikan tenant, aplikasi memastikan baris) | Sesuai matriks peran; Member hanya tugas/agenda miliknya; Auditor tanpa tulis |
| `task_status_history` | Anggota aktif | Server-only tulis |
| `documents` | Mengikuti visibilitas: `private` → uploader + Owner/Admin; `team` → anggota aktif; `public` → ditahan sampai S20 (G1-R08) | Sesuai §2.2.2; delete via aksi (hard delete + hapus objek Storage) |
| `audit_logs` | Owner/Admin/Auditor | Server-only, append-only |
| `notifications` | Penerima sendiri saja | Penerima boleh update `read_at` miliknya; INSERT server-only |
| `subscription_*` (11 tabel) | Owner workspace itu (billing) + operator platform (verifikasi) — anggota tim tanpa capability billing: **tidak bisa baca** | Server-only / operator via aksi; peran aplikasi tidak bisa UPDATE field finansial |
| `sync_operations` / `sync_conflicts` | Anggota aktif workspace itu | Server-only tulis (via endpoint sinkron) |
| `resident_contacts` | — | **Tabel tidak dibuat** (gated; G1-Q15) |

**Kasus uji RLS wajib (Gate 2/5):** lintas-workspace (user A tidak bisa
baca/tulis workspace B), eskalasi peran (Member memanggil aksi Admin →
`FORBIDDEN` + RLS menolak), Auditor read-only (semua tulis ditolak),
dokumen `public` tidak bocor sebelum S20, service-role tidak ada di bundle
klien, `token_hash` tidak bisa di-SELECT.

**Storage policies:** bucket `documents` + `payment-proofs` privat;
path prefix `workspace_id/...`; akses hanya via signed URL berjangka +
cek keanggotaan server-side; upload hanya dengan signed upload URL yang
dibuat server.

## 8. Audit, retensi & larangan field (A5 T-9–T-13)

### 8.1 Audit — apa yang ditulis

Append-only (`audit_logs` + `module_audit_events` +
`subscription_audit_logs`). Ditulis server-side untuk:

- Perubahan peran/keanggotaan (undang, terima, ubah peran, tangguh,
  aktifkan lagi, transfer kepemilikan).
- Publikasi profil/visi-misi; hapus dokumen/misi.
- Export laporan (setiap export).
- Perubahan pengaturan workspace; perubahan modul.
- Semua aksi billing (checkout, bukti bayar, verifikasi, persetujuan,
  penolakan, refund, perubahan harga, consent auto-renew).
- Login gagal/berhasil (ringkas, §1.6); reset password; pencabutan sesi.
- Penyelesaian konflik sinkron yang menyangkut status.

Metadata **allowlist saja** (id, aksi, field yang berubah — tanpa isi
lengkap catatan pribadi, tanpa secret, tanpa password). `audit_logs`
append-only untuk peran aplikasi (tidak ada UPDATE/DELETE lewat RLS).

### 8.2 Retensi audit (A5 T-10)

| Log | Retensi (usulan Gate 2) | Catatan |
|---|---|---|
| `audit_logs` | Minimum 24 bulan, lalu arsip (bukan hapus) | Menunggu legal review (G1-Q2) — angka 24 bln adalah usulan; bila legal review menetapkan lain, migrasi kebijakan mengikuti |
| `subscription_audit_logs` + `subscription_events` | Minimum 5 tahun (sejalan dengan kewajiban pembukuan/retensi finansial yang umum) — **usulan, menunggu legal review** | Catatan finansial tidak pernah dihapus seketika atas permintaan (BILLING_SPEC §9) |
| `module_audit_events` | Minimum 24 bulan | Sama dengan `audit_logs` |
| Log login gagal | 12 bulan | Cukup untuk investigasi brute-force |
| `sync_operations` (jejak idempotensi) | 90 hari | Setelah itu op lama boleh dipangkas (retry setelah 90 hari memakai `op_id` baru) |

### 8.3 Banned-field list (A5 T-12)

Field/kolom berikut **dilarang** di skema, migrasi, dan kode — ditegakkan
lint migrasi + grep CI:

`political_preference`, `support_score`, `support_level`, `voting_intention`,
`religion`, `ethnicity`, `health_status`, `political_opinion`,
`microtargeting_segment`, `persuasion_score`, dan varian ejaannya
(`*_score` politik apa pun). Pengecualian: **tidak ada** di MVP. Bila
suatu hari dibutuhkan (mis. fitur gated `resident_contacts`), wajib lewat
legal review + ADR + persetujuan nobi (G1-Q15) — bukan lewat migrasi biasa.

### 8.4 Kata terlarang & agregasi (A5 T-13)

- Daftar kata terlarang formal (framing Pilkada/Bupati/KPU, klaim
  "terverifikasi" untuk data demo, dsb.) dimasukkan ke QA Test Plan dan
  digrep di CI — mengikuti daftar Gate 1 (handoff §12.8 / QA).
- **Ambang agregasi minimum:** laporan agregat tidak menampilkan kelompok
  < 5 individu (bila suatu hari ada data warga) — di MVP tidak ada data
  warga, jadi aturan ini dicatat sebagai pengaman, bukan fitur aktif.
- **Larangan ekspor kontak warga:** tidak ada ekspor kontak warga karena
  tidak ada datanya (fitur gated).

## 9. Health endpoint

`GET /api/health` (Route Handler, publik, rate limit §1.6):

```json
{ "status": "ok", "build": "<build-id>", "time": "<UTC ISO>" }
```

- **Tanpa** env var, URL DB, atau diagnostik provider.
- Dipakai Vercel/monitoring (Gate 6) + smoke test Gate 2.
- Bila DB tidak terjangkau: status `degraded` (tanpa detail error internal)
  + HTTP 503 — supaya monitor bisa membedakan, tanpa membocorkan
  penyebab.

## 10. Keputusan terbuka (G2-Q1–G2-Q13) — butuh jawaban A0/nobi

| ID | Pertanyaan | Rekomendasi A7 (dipakai bila belum dijawab) |
|---|---|---|
| G2-Q1 | Perilaku gate entitlement sebelum pembayaran pertama: apa yang boleh dilakukan Owner sebelum langganan aktif? | Setup wizard 3 langkah + halaman billing + baca diizinkan; tulis operasional (program/agenda/tugas/dokumen) diblokir `SUBSCRIPTION_REQUIRED` sampai entitlement aktif |
| G2-Q2 | Dual-control verifikasi manual: tetap 2 operator berbeda di MVP, atau 1 orang cukup di awal? | Tetap 2 orang (T-14 mengikat). Pengecualian 1 orang hanya bila nobi memutuskan eksplisit + dicatat |
| G2-Q3 | Jendela bayar invoice manual: berapa lama? | 3×24 jam sejak checkout |
| G2-Q4 | MFA wajib Owner/Admin: sejak Gate 2 atau bertahap? | Wajib sejak Gate 2 (T-5). Bila memberatkan, Owner wajib dulu, Admin menyusul sebelum produksi |
| G2-Q5 | Retensi audit log: 24 bln / 5 thn finansial (usulan §8.2)? | Pakai usulan §8.2; final menunggu legal review (G1-Q2) |
| G2-Q6 | Nilai rate limit §1.6 — setuju? | Pakai nilai §1.6; sesuaikan dari telemetri |
| G2-Q7 | Satu user boleh punya >1 workspace? | Ya (pemilih workspace, §1.2.2) |
| G2-Q8 | Strategi konflik sinkron default (§5.6): server-menang untuk status, LWW field konten — setuju? | Ya, pakai §5.6 |
| G2-Q9 | Siapa operator platform pertama (verifikator + approver billing)? | Nobi menunjuk (minimal 2 orang untuk dual-control) |
| G2-Q10 | Provider email untuk undangan/reset password/verifikasi: bawaan Supabase dulu, atau SMTP kustom sejak Gate 2? | Bawaan Supabase di Gate 2; SMTP kustom bila nobi meminta |
| G2-Q11 | Langganan mengikuti workspace atau individu Owner saat transfer kepemilikan? | Mengikuti workspace (§2.5); `user_id` pembeli awal tetap di snapshot kontrak |
| G2-Q12 | Outbox sinkron yang belum terkirim saat logout: dibuang dengan peringatan, atau ditahan? | Dibuang dengan peringatan eksplisit + tombol "Sinkronkan dulu" (§5.7) |
| G2-Q13 | Member boleh membaca daftar program workspace? | Ya (program = rencana bersama; yang dibatasi adalah tulis + detail tugas orang lain) — §6.2 |

**Yang tetap menunggu nobi dari Gate 1:** G1-Q2 (legal review — blocker
produksi), G1-Q4 (mode demo), G1-Q5 (foto profil — rekomendasi tetap
inisial), G1-Q6 (token warna — rekomendasi `#14213D`), G1-Q7 (preset
laporan 7/30 hari). Tidak ada yang diputuskan sepihak di dokumen ini.

## 11. Yang TIDAK dikerjakan di Gate 2 (jejak ke gate berikut)

| Item | Gate | Alasan |
|---|---|---|
| Implementasi UI S01–S19 + checkout/billing UI | Gate 3 | Gate 2 = fondasi + skema + kontrak aksi |
| Implementasi SyncEngine client + endpoint sinkron | Gate 3 | Desain di §5; skema pendukung di migrasi Gate 2 |
| PWA (Serwist, cache shell, install) | Gate 4 | — |
| `payment_webhook_events` + `createCheckout` provider + webhook | Pasca-MVP (provider dipilih) | G1-Q1 manual; webhook ditunda |
| `subscription_addons` | Bila add-on pertama didefinisikan | Tidak diperlukan untuk launch |
| S20 profil publik, S21 UI modul, S22 aktivasi Governance | Pasca-MVP (S21 kerangka Gate 2/3) | Governance dorman |
| `resident_contacts` | Gated — hanya setelah legal review + nobi | G1-Q15 |
| Deploy Vercel, repo `nobitanub/kadesa` | Gate 2 setup (di luar dokumen ini) / Gate 6 | Bukan tugas desain backend |
| Migrasi yang dijalankan ke Supabase produksi | — (implementasi Gate 2) | Dokumen ini tidak menjalankan migrasi apa pun |
| Kanban tugas | Dihapus dari MVP (G1-R11) | — |
| Export PDF | Ditunda (Gate 3 akhir / v1.3) | CSV + `.txt` cukup di MVP |

---

## Lampiran A — Kode error kanonik

| Kode | Arti | HTTP (bila via Route Handler) |
|---|---|---|
| `UNAUTHENTICATED` | Tidak ada sesi valid | 401 |
| `FORBIDDEN` | Sesi valid, tanpa kapabilitas/keanggotaan | 403 |
| `NOT_FOUND` | Entitas tidak ada / bukan hak pemanggil (generik) | 404 |
| `VALIDATION_FAILED` | Payload gagal Zod (+ `fieldErrors`) | 400 |
| `CONFLICT` | Bentrok keadaan (mis. undangan aktif sudah ada, hapus misi terakhir, checkout ganda) | 409 |
| `INVALID_TRANSITION` | Transisi status ilegal | 409 |
| `MODULE_NOT_ACTIVE` | Modul tidak aktif untuk workspace | 403 |
| `SUBSCRIPTION_REQUIRED` | Tidak ada entitlement aktif untuk operasi berbayar | 402 |
| `RATE_LIMITED` | Lewat batas rate limit (+ `Retry-After`) | 429 |
| `DUAL_CONTROL_VIOLATION` | Operator yang sama mencoba langkah 1 + 2 verifikasi | 403 |
| `SYNC_CONFLICT` | Operasi sinkron bertabrakan dengan versi server | 409 (per-op, dalam 207) |
| `PAYMENT_WINDOW_EXPIRED` | Jendela bayar manual habis | 409 |
| `INTERNAL_ERROR` | Kesalahan server (tanpa detail internal) | 500 |

Pesan `message` berbahasa Indonesia, generik, tanpa detail internal.

## Lampiran B — Pemetaan nama aksi Space → kanonik produksi

Nama Space (22 aksi v1–v1.2, huruf-kecil-gabung) **internal Space, tidak
dibawa**. Nama kanonik produksi (camelCase, API_CONTRACT §4 + Gate 1 §4.2):

| Space | Produksi (kanonik) | Status |
|---|---|---|
| `addtask` | `createTask` | ✅ |
| `updatetask` | `updateTask` | ✅ |
| `settaskstatus` | `changeTaskStatus` | ✅ |
| `deletetask` | `changeTaskStatus(→cancelled)` | ✅ (hapus = batal, G1-R12) |
| `addevent` | `createEvent` | ✅ |
| `updateevent` | `updateEvent` | ✅ |
| `deleteevent` | `cancelEvent` | ✅ (hapus = batal) |
| `seteventstatus` | `changeEventStatus` | ✅ |
| `addprogram` | `createProgram` | ✅ |
| `updateprogram` | `updateProgram` | ✅ |
| `setprogramstatus` | `changeProgramStatus` / `archiveProgram` | ✅ (baru Gate 2, R-12) |
| `deleteprogram` | `archiveProgram` | ✅ (hapus = arsip) |
| `adddocument` | `createDocumentUploadUrl` + `completeDocumentUpload` | ✅ (alur 3 langkah, bukan metadata saja) |
| `updatedocument` | `updateDocumentMetadata` | ✅ |
| `deletedocument` | `deleteDocument` | ✅ (hard delete diizinkan) |
| `addmember` | `inviteMember` + `acceptInvitation` | ✅ (undangan nyata bertoken) |
| `setmemberrole` | `updateMemberRole` | ✅ |
| `setmemberstatus` | `suspendMember` (+ `reactivateMember`; alih tugas wajib) | ✅ |
| `getdashboard` | `getDashboard` (komposisi read) | ✅ |
| `clearall` | — | ❌ tidak ada di produksi |
| `seeddemo` | — | ❌ tidak ada di produksi |
| `setdemorole` | — | ❌ tidak ada di produksi |
| (v1.2) `updateCandidateProfile` | `updateCandidateProfile` | ✅ (nama sudah kanonik) |
| (v1.2) `publishCandidateProfile` | `publishCandidateProfile` | ✅ |
| (v1.2) `updateVision` | `upsertVisionMissionItem` | ✅ |
| (v1.2) `publishVision` | `publishVisionMissionItem` | ✅ |
| (v1.2) `addMission` / `updateMission` | `upsertVisionMissionItem` | ✅ |
| (v1.2) `deleteMission` | `deleteVisionMissionItem` | ✅ |
| (v1.2) `moveMission` | `reorderVisionMissionItems` | ✅ |
| (v1.2) `publishMissions` | `publishVisionMissionItem` (scope section) | ✅ |
| (v1.2) `undoProfileVision` | — | ❌ tidak ada endpoint `undo*` (§0.7) |

## Lampiran C — Jejak keputusan Gate 1 yang dipakai

G1-R03 (photo_path nullable tanpa upload) · G1-R04 (Gate 2 boleh mulai tanpa
provider) · G1-R05 (matriks produksi) · G1-R06 (`events.program_id`
nullable) · G1-R07 (`notification_prefs` jsonb allowlist) · G1-R08
(`visibility='public'` ditahan) · G1-R09 (hapus workspace = workflow tata
kelola, bukan soft-delete) · G1-R10 (impor CSV Space ditunda) · G1-R12
(larangan hard delete) · G1-R13 (badge = belum dibaca) · G1-R15 (`is_seed`
kolom ada, baris seed tidak ada di produksi) · G1-R17 (13 tabel billing) ·
G1-R18 (data lokal tetap + auto-sinkron; ADR 0003 diamendemen) · ADR 0002
(batas modul) · ADR 0004 (RLS + guard) · ADR 0006 (nama aksi kanonik) ·
ADR 0007 (realtime selektif + badge) · A5 T-1–T-15 (persyaratan keamanan
mengikat Gate 2 — dipetakan di §1–§8).
