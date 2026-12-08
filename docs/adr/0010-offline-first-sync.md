# ADR 0010 — Mesin Sinkron Offline-First (G1-R18)

- Status: Diajukan (Gate 2)
- Tanggal: 2026-12-08
- Penulis: A3 — Solution Architect (Gate 2)
- Mengamendemen: ADR 0003 (amandemen G1-R18), PWA_SPEC §4, SECURITY_PRIVACY §5 (T-11)
- Terkait: ADR 0004 (RLS), ADR 0006 (Server Actions + Zod), ADR 0007 (Realtime selektif)

## Konteks

Gate 1 awalnya menolak penyimpanan lokal total (ADR 0003 versi awal:
"penyimpanan lokal ditolak total"). Nobi memutuskan sebaliknya pada
2026-12-08 (G1-R18): **data lokal TETAP dipertahankan dan AUTO-SINKRON ke
Supabase**. Aplikasi produksi bersifat offline-first: penyimpanan lokal di
perangkat adalah salinan kerja/cache, Supabase PostgreSQL adalah sumber
kebenaran dan tujuan sinkronisasi otomatis.

Keputusan ini membalik penolakan X-1 prototipe (data lokal per perangkat
tanpa sinkronisasi) menjadi **X-1 terbalik**: data lokal per perangkat
DIPERTAHANKAN, tetapi kini dengan sumber kebenaran server + sinkronisasi
otomatis. Yang tetap ditolak total dari ADR 0003 hanyalah penyimpanan lokal
**sebagai pengganti autentikasi/peran** (sakelar peran demo,
`workspace_id`/role/actor dari client).

Batasan yang membentuk desain ini:

- Prototipe tidak pernah menguji offline/sinkronisasi sama sekali (tidak ada
  backend, tidak ada identitas). Tidak ada bukti perilaku sinkron dari Space;
  semua di bawah ini adalah desain baru Gate 2, bukan adaptasi prototipe.
- PWA_SPEC §4 sudah mengizinkan draf offline hanya untuk form risiko rendah
  (agenda/tugas), dengan idempotency key dari client, dan dibersihkan saat
  logout/ganti akun. ADR ini memperluas cakupan itu secara terkontrol (lihat
  § "Cakupan entitas").
- A5 T-11 (persyaratan mengikat Gate 2): draf offline hanya field berisiko
  rendah; kontak/nama warga tidak boleh offline; `cache: 'no-store'` untuk
  dokumen privat.
- Billing tidak pernah offline (PWA_SPEC § "Billing cache rule": butuh
  verifikasi server online).

## Keputusan

### 1. Lapisan lokal: IndexedDB, bukan localStorage

- Salinan kerja offline disimpan di **IndexedDB** (satu database per origin,
  dipartisi per `workspace_id` di dalam store), bukan localStorage.
  localStorage hanya untuk flag kecil non-data (mis. `kadesa:last-workspace-id`
  untuk memilih workspace saat buka) — tidak pernah untuk isi data, token,
  atau peran.
- Alasan: data domain (tugas/agenda/program) berbentuk tabel berelasi dengan
  antrean; localStorage (string sinkron, ~5 MB, tanpa indeks/query) tidak
  cocok dan rawan korupsi parsial. IndexedDB memberi transaksi atomik
  per operasi antrean.
- Token sesi **tidak pernah** disimpan di localStorage/IndexedDB (A5 T-7:
  auth cookie-based SSR). Sinkron hanya berjalan saat ada sesi Supabase yang
  valid; tanpa sesi, salinan lokal hanya bisa dibaca setelah login ulang
  (lihat §7).

### 2. Sumber kebenaran: server menang, konflik tidak pernah menimpa diam-diam

- **Supabase PostgreSQL adalah sumber kebenaran.** Bila ada perbedaan, versi
  server yang dipakai untuk tampilan setelah sinkron.
- **Tidak ada penimpaan diam-diam.** Bila perubahan lokal bertabrakan dengan
  perubahan server pada baris yang sama, salinan lokal yang kalah disimpan
  di store lokal `sync_conflicts` dan ditampilkan ke pengguna
  ("Versi server dipakai; salinanmu tersimpan — lihat / terapkan ulang"),
  bukan dibuang. Menerapkan ulang berarti membuat edit baru (versi baru),
  bukan menimpa paksa versi server.
- Prinsip ini adalah koreksi atas kegagalan pola prototipe P-10 (backfill
  idempoten: "hanya isi yang kosong, tidak pernah timpa nilai pengguna") —
  diterapkan di sini pada skala sinkronisasi, bukan hanya seed.

### 3. Penanda status sinkron (per baris + per workspace)

Setiap baris domain yang bisa offline membawa kolom lokal (hanya di
IndexedDB, bukan kolom server — kecuali `updated_at` yang sudah ada):

| Penanda lokal | Arti |
|---|---|
| `sync_status` | `synced` \| `pending` \| `conflict` \| `error` |
| `synced_at` | Waktu terakhir baris ini dikonfirmasi server (ISO, UTC) |
| `client_id` | UUID v4 yang dibuat client saat baris dibuat — kunci idempotensi, stabil selamanya |
| `base_version` | `version` server yang terakhir diketahui saat edit lokal dibuat |
| `local_updated_at` | Waktu edit lokal terakhir |

Di sisi server, setiap tabel domain yang disinkronkan memakai kolom yang
sudah ada di DATA_MODEL (`updated_at`) **ditambah satu kolom baru**:

- `version integer NOT NULL DEFAULT 1` — naik +1 di setiap UPDATE server
  (optimistic concurrency). Ditambahkan di migrasi Gate 2 untuk
  `programs`, `events`, `tasks`, `candidate_profiles`,
  `vision_mission_items`. Tanpa `version`, konflik tidak bisa dideteksi
  dengan andal (membandingkan `updated_at` saja rapuh karena jam client
  tidak dipercaya).

Di sisi workspace (satu baris per workspace di store lokal `sync_state`):

| Penanda | Arti |
|---|---|
| `last_pull_at` / `pull_cursor` | Watermark tarik terakhir (lihat §5) |
| `last_push_at` | Waktu terakhir antrean naik kosong |
| `pending_count` | Jumlah operasi antrean yang belum terkirim |
| `last_error` | Pesan error sinkron terakhir (tanpa detail internal server) |

UI menampilkan penanda ini: banner offline + "Terakhir disinkronkan
<pukul WIB>" + jumlah perubahan tertunda. Tidak ada janji "tersimpan di
cloud" bila `pending_count > 0`.

### 4. Arah naik: antrean offline (outbox) + idempotensi

- Semua mutasi offline ditulis dulu ke **outbox** (store IndexedDB
  `sync_outbox`, satu baris per operasi, FIFO per entitas):
  `{ op_id (UUID v4), entity, entity_id (client_id), action, payload,
  base_version, created_at, attempts, status }`.
- `op_id` adalah kunci idempotensi end-to-end: server menyimpan
  `client_op_id` di tabel baru `sync_operations` (lihat §8) dan menolak
  duplikat. Retry yang sama tidak pernah menggandakan efek — pola yang
  sama dengan webhook idempotent billing, diterapkan ke sinkron.
- ID baris dibuat client sebagai UUID v4, sehingga referensi antar-baris
  (mis. tugas → `program_id`) tetap stabil saat dibuat offline.
- Saat online, outbox dikirim berurutan (FIFO per entitas; urutan antar
  entitas mengikuti dependensi: program → agenda/tugas). Pengiriman lewat
  Server Action batch baru `syncPush` (lihat §8; penambahan kontrak —
  butuh konfirmasi A0, lihat Keputusan Terbuka K-1).
- Setiap operasi melewati jalur mutasi normal di server: resolve user →
  membership aktif → kapabilitas → validasi Zod → mesin status →
  `workspace_id` dari sesi. **Tidak ada jalan pintas sinkron** yang
  melewati otorisasi. RLS tetap berlaku.
- Bila server menolak satu operasi (mis. transisi status tidak valid,
  `base_version` sudah berubah, kapabilitas dicabut), operasi itu ditandai
  `error`/`conflict`, antrean **tidak macet**: operasi berikutnya tetap
  diproses; operasi gagal ditampilkan untuk ditindaklanjuti pengguna.
- Batas: `attempts` maks 5 dengan backoff; setelah itu status `error`
  permanen sampai pengguna memilih "Coba lagi" atau "Buang perubahan".

### 5. Arah turun: tarik berbasis watermark + tombstone

- Tarik lewat Server Action baru `syncPull` (lihat §8): client mengirim
  `pull_cursor` (terakhir `updated_at` server yang diterima + id
  tie-break); server mengembalikan baris yang berubah sejak cursor
  (batas 500 baris per tarik, cursor pagination), plus tombstone hapus.
- Baris yang berubah = `updated_at > cursor`, di-scope ke workspace,
  dan hanya baris yang boleh dibaca peran pengguna (RLS + kapabilitas).
- Hapus keras (hanya `deleteDocument` dan `deleteVisionMissionItem` yang
  diizinkan hard delete, G1-R12) tidak bisa dideteksi dari `updated_at`
  karena barisnya hilang. Maka server menyimpan **tombstone** di tabel
  baru `sync_tombstones` (`workspace_id`, `entity`, `entity_id`,
  `deleted_at`) selama **30 hari**; tarik menyertakan tombstone dalam
  jendela itu. Setelah 30 hari, client yang belum pernah sinkron wajib
  tarik penuh (reset lokal workspace itu). Retensi 30 hari adalah usulan —
  butuh konfirmasi A0 (Keputusan Terbuka K-4).
- Alternatif yang dipertimbangkan dan ditolak: tabel log perubahan umum
  (`sync_changes`) untuk semua tulis — ditolak untuk Gate 2 karena
  menambah satu tulis di setiap mutasi dan risiko inkonsistensi log vs
  tabel; watermark `updated_at` + tombstone cukup untuk fondasi. Bila
  kebutuhan audit perubahan sinkron muncul, log dapat ditambah di Gate 4
  tanpa mengubah protokol client.
- Pemicu tarik: (a) saat aplikasi dibuka / workspace dibuka; (b) setelah
  outbox kosong (push → pull); (c) saat Realtime (ADR 0007) memberi sinyal
  perubahan di workspace yang sedang dibuka — Realtime hanya pemicu,
  bukan kanal data; (d) manual ("Segarkan"). Tidak ada polling interval
  tetap.

### 6. Resolusi konflik (per entitas)

Aturan default: **server menang, salinan lokal diawetkan**. Rincian:

| Situasi | Hasil |
|---|---|
| Edit lokal vs edit server pada baris sama (`base_version` ≠ `version` server) | Server menang; salinan lokal → `sync_conflicts`, UI menawarkan "Terapkan ulang sebagai edit baru" atau "Buang salinanku" |
| Edit lokal atas baris yang sudah dihapus server (tombstone) | Operasi ditolak (`error`); salinan lokal diawetkan di `sync_conflicts` |
| Transisi status lokal vs status server yang sudah berubah | Ditolak server (mesin status, API_CONTRACT §1 butir 8); client tarik ulang lalu pengguna mengulang aksi dari status baru |
| Buat baris offline + baris yang sama dibuat server (duplikat isi) | Tidak mungkin duplikat identitas (ID client UUID unik); duplikat isi (judul sama) dibiarkan — bukan konflik sistem, pengguna yang merapikan |
| Hapus lokal (arsip/batal) vs edit server | Arsip/batal adalah transisi status → ikut aturan baris pertama |
| Dua perangkat mengedit baris sama, keduanya online | Yang tiba kedua di server kalah (optimistic concurrency `version`); yang kalah mendapat konflik saat tarik berikutnya |

Yang **bukan** konflik dan tidak perlu resolusi: perubahan pada baris yang
berbeda, dan perubahan yang tiba saat client belum punya salinan lokal
(tarik biasa).

### 7. Cakupan entitas offline (Gate 2 — fondasi)

| Entitas | Baca offline | Buat/ubah offline |
|---|---|---|
| `tasks` | Ya | Ya (termasuk `changeTaskStatus`; history ditulis server saat push) |
| `events` (agenda) | Ya | Ya (buat/ubah; `recordEventOutcome` hanya online — butuh hasil yang dicatat server) |
| `programs` | Ya | Ya (buat/ubah; `archiveProgram` hanya online) |
| `candidate_profiles`, `vision_mission_items` | Ya | **Tidak di Gate 2** — draf profil/visi hanya online; publikasi (`publish*`) selalu online dan butuh kapabilitas `Publish` (A5 T-1) |
| `documents` (metadata + isi file) | **Tidak** | **Tidak** — T-11: `cache: 'no-store'` untuk dokumen privat; upload butuh Storage online + signed URL |
| `memberships`, `invitations`, `workspaces` (pengaturan) | Tidak (baca online) | Tidak — perubahan keanggotaan/peran selalu online + audit |
| Billing (seluruh 13 tabel) | Tidak | Tidak — butuh verifikasi server online (PWA_SPEC billing cache rule) |
| `audit_logs`, `notifications` | Tidak (notifikasi ditarik online) | Tidak — append-only server |
| `resident_contacts` | — | **Tidak ada** — tabel gated, tidak dibuat (G1-R03 risiko; legal review blocker) |

Cakupan ini mengikuti PWA_SPEC §4 (draf risiko rendah: agenda/tugas)
dengan tambahan program yang risikonya setara. Perluasan cakupan ke profil/
visi adalah pekerjaan Gate 4, bukan Gate 2.

### 8. Perubahan skema & kontrak yang dibutuhkan (Gate 2)

**Migrasi baru (di luar migrasi 0001–0005 Gate 1 §3.4):**

- `0006-sync`: tambah kolom `version integer NOT NULL DEFAULT 1` ke
  `programs`, `events`, `tasks`, `candidate_profiles`,
  `vision_mission_items`; indeks `(workspace_id, updated_at)` untuk tarik
  (sebagian sudah ada di DATA_MODEL §5 — lengkapi yang kurang).
- `0007-sync-ops`: tabel `sync_operations` (`id uuid PK`,
  `workspace_id`, `user_id`, `client_op_id text UNIQUE`,
  `entity text`, `entity_id uuid`, `action text`, `result text`,
  `created_at`) — jejak idempotensi push; dibersihkan berkala (retensi
  90 hari, job terjadwal; data ini bukan audit log pengguna).
- `0008-sync-tombstones`: tabel `sync_tombstones` (`id uuid PK`,
  `workspace_id`, `entity text`, `entity_id uuid`, `deleted_at`,
  UNIQUE (`workspace_id`, `entity`, `entity_id`)) — retensi 30 hari.
- RLS: `sync_operations` dan `sync_tombstones` hanya dibaca/ditulis
  server-side (service/owner arsitektur: policy `USING (false)` untuk
  peran aplikasi, akses lewat fungsi server dengan hak yang diperiksa
  manual — pola yang sama dengan `task_status_history` tulis server-only).
  Tombstone dibaca client hanya lewat `syncPull`, tidak lewat query
  langsung.

**Operasi baru (tambahan ke API_CONTRACT §4 — butuh konfirmasi A0, K-1):**

- `syncPush({ operations: SyncOperation[] })` — Server Action batch;
  mengembalikan hasil per operasi (`applied` / `conflict` /
  `rejected { code }` + `server_version` saat ini).
- `syncPull({ workspace_id?, cursor?, limit? })` — Server Action baca;
  `workspace_id` tetap dari sesi/keanggotaan, bukan payload (aturan
  API_CONTRACT §1 butir 2e); mengembalikan `{ changes, tombstones,
  new_cursor }`.

**Tidak ada perubahan** pada 32 aksi prototipe → kontrak yang sudah
dipetakan Gate 1; sinkron adalah lapisan transport di atas aksi yang sama,
bukan aksi bisnis baru.

### 9. Keamanan & privasi (mengikat)

- Salinan lokal terikat ke pengguna + workspace: IndexedDB dibersihkan
  untuk pengguna itu saat logout/ganti akun (PWA_SPEC §4, ADR 0003 butir
  6 yang dipertahankan). Ganti workspace = ganti partisi; tidak ada
  bocor lintas-workspace di client.
- Tidak ada data sensitif di salinan lokal: tanpa kontak/nama warga
  (tidak ada tabelnya), tanpa dokumen privat, tanpa billing, tanpa token
  undangan, tanpa `token_hash`.
- Perangkat bersama berisiko: salinan lokal bisa dibaca siapa pun yang
  memegang perangkat yang tidak terkunci. Mitigasi Gate 2: (a) cakupan
  entitas dibatasi (§7); (b) banner "Perangkat ini menyimpan salinan
  data workspace" di Pengaturan + tombol "Hapus salinan lokal";
  (c) logout menghapus salinan. Enkripsi IndexedDB di perangkat
  **tidak** dijanjikan di Gate 2 (kunci enkripsi per-perangkat adalah
  pekerjaan Gate 4; dicatat sebagai risiko R-S3 di dokumen arsitektur).
- Sinkron tidak pernah mengirim `workspace_id`/role/actor dari client;
  server menyelesaikannya dari sesi (ADR 0003 yang dipertahankan).

## Konsekuensi

- Fondasi Gate 2 bertambah: skema `version` + 2 tabel + 2 operasi sinkron +
  modul client `lib/sync/` (outbox, IndexedDB, konflik). Ini adalah
  pekerjaan fondasi, bukan sinkron penuh: UI konflik lengkap, uji konflik
  E2E, dan perluasan cakupan adalah Gate 3–4.
- Kegagalan sinkron tidak pernah menghilangkan data pengguna secara diam-
  diam; kegagalan yang terlihat (konflik/error) lebih baik daripada
  keberhasilan yang salah.
- Perangkat yang lama offline (>30 hari) wajib tarik penuh — perilaku ini
  harus dijelaskan di UI, bukan gagal diam-diam.
- Biaya: setiap mutasi domain menambah +1 `version`; setiap hapus keras
  menambah satu tombstone. Keduanya murah dan terindeks.

## Status DRAFT 0008/0009 — tidak disentuh

ADR ini memakai nomor 0010 karena 0008 (mode demo) dan 0009 (token warna)
masih DRAFT menunggu nobi (G1-Q4, G1-Q6) dan nomornya tidak boleh dipakai
ulang. ADR 0002–0007 disetujui Gate 1 sebagai teks di dokumen Gate 1
(`gate1/a3-architecture-validation.md` §4 + paket persetujuan §1.2) dan
belum ada sebagai file di `KADES/docs/adr/` — materialisasi file-file itu
adalah tugas scaffold Gate 2, bukan bagian ADR ini.
