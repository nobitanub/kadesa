# Gate 2 — Protokol Mesin Sinkron Offline-First (pendukung `gate2-backend.md`)

**Proyek:** Kadesa v2.1 — Gate 2
**Status:** Desain rinci protokol. Implementasi (SyncEngine client +
endpoint) di Gate 3. Skema server pendukung (`version`, `sync_operations`,
`sync_conflicts`) dibuat di migrasi Gate 2 (0007).

## 1. Model data lokal (IndexedDB `kadesa_local`)

| Store | Isi | Kunci |
|---|---|---|
| `tasks`, `events`, `programs`, `documents_meta`, `vision_mission_items`, `candidate_profiles` | Mirror baris server + kolom lokal `_sync_status` (`synced`/`pending`/`conflicted`/`error`), `_local_updated_at`, `_server_version` | `id` (server id) atau `local_id` (uuid client, sebelum punya server id) |
| `sync_outbox` | Antrean mutasi (lihat §2) | `op_id` |
| `sync_state` | `{ workspace_id, watermark: { updated_at, id }, last_synced_at, pending_count }` | `workspace_id` |
| `members_cache` | Daftar anggota + peran (read-only, untuk assignee/PIC) | `user_id` |

**Yang TIDAK ada di `kadesa_local`:** token/sesi auth; isi file dokumen;
data billing/finansial; audit log; kontak warga (tidak ada fiturnya).
Seluruh store dihapus saat logout/ganti akun (`gate2-backend.md` §5.7).

## 2. Amplop operasi (push)

Satu operasi dalam batch `POST /api/sync/push`:

```jsonc
{
  "op_id": "uuid — dibuat sekali di perangkat, tidak berubah saat retry",
  "entity_type": "task | event | program | document_meta | vision_mission_item | candidate_profile",
  "entity_local_id": "uuid client (untuk pemetaan dalam batch)",
  "entity_server_id": "uuid server (bila baris sudah ada di server)",
  "operation": "create | update | change_status | cancel | archive",
  "base_version": 3,          // version server terakhir yang dilihat client
  "payload": { /* field yang sama dengan Server Action setara (§6.9) */ },
  "client_updated_at": "2026-12-08T10:00:00Z"
}
```

**Aturan:**

- Batch: `{ "ops": [ … ] }`, maks **50 op/batch**. Lebih dari itu →
  `VALIDATION_FAILED` untuk seluruh batch (client memecah sendiri).
- `workspace_id` **tidak** dikirim client — di-resolve server dari sesi.
- `payload` divalidasi ulang server dengan skema Zod aksi setara
  (mis. op `change_status` pada task → `ChangeTaskStatusSchema`).
- Operasi yang dilarang offline **tidak masuk outbox** dan ditolak bila
  dikirim: publikasi (`publish*`), upload file, aksi billing, aksi
  admin/modul.
- Respons: HTTP **207 Multi-Status**:
  ```jsonc
  {
    "results": [
      { "op_id": "…", "status": "applied", "server_id": "…", "server_version": 4 },
      { "op_id": "…", "status": "conflicted", "server_id": "…", "server_version": 5,
        "reason": "status_changed_on_server", "conflict_id": "…" },
      { "op_id": "…", "status": "rejected", "reason": "forbidden" }
    ],
    "local_id_map": { "<entity_local_id>": "<server_id>" }
  }
  ```
- `local_id_map` memetakan local id → server id untuk op `create` dalam
  batch yang sama (mis. tugas dibuat mengacu ke program yang baru dibuat
  di batch yang sama).

**Pemrosesan server per op (transaksi per op, bukan per batch — supaya
satu op gagal tidak menggagalkan 49 lainnya):**

1. Cek `sync_operations(workspace_id, op_id)` — sudah ada → kembalikan
   hasil tersimpan (idempotent).
2. Guard §0.1 (`gate2-backend.md`): membership + kapabilitas + modul +
   entitlement.
3. Validasi Zod payload.
4. Optimistic concurrency: `base_version` vs `version` server.
   - Sama → terapkan: mutasi domain + `version = version + 1` +
     `task_status_history` (bila status) + tulis `sync_operations`
     (`applied`).
   - Beda → klasifikasikan konflik (§4) → tulis `sync_operations`
     (`conflicted`) + baris `sync_conflicts` (bila belum ada yang `open`
     untuk entitas itu) → kembalikan `conflicted`.
   - Guard/Zod gagal → tulis `sync_operations` (`rejected`, alasan
     generik) → kembalikan `rejected`.
5. `updated_at` server selalu `now()` server (bukan `client_updated_at`).

## 3. Pull (watermark)

**Permintaan:** `GET /api/sync/pull?since_updated_at=<ISO>&since_id=<uuid>&limit=200`

- `since_*` kosong = pull awal (seluruh baris workspace, paginasi).
- `limit` maks 200, default 200.
- `workspace_id` dari sesi (bukan query param).

**Respons:**

```jsonc
{
  "changes": [
    { "entity_type": "task", "entity_id": "…", "operation": "upsert",
      "data": { /* baris lengkap */ }, "version": 4, "updated_at": "…" },
    { "entity_type": "program", "entity_id": "…", "operation": "tombstone",
      "data": { "status": "archived" }, "version": 7, "updated_at": "…" }
  ],
  "watermark": { "updated_at": "…", "id": "…" },
  "has_more": false
}
```

**Aturan:**

- Watermark **global per workspace** (satu cursor `{ updated_at, id }`),
  bukan per tabel — karena semua tabel domain punya `updated_at` dan
  query pull adalah `UNION ALL` per tabel yang difilter
  `(updated_at, id) > (since_updated_at, since_id)` + `ORDER BY
  updated_at, id LIMIT n`. Ini cukup di MVP; bila volume membesar,
  watermark per tabel dapat ditambahkan tanpa mengubah kontrak client
  (watermark menjadi objek per tabel).
- `tombstone` dikirim untuk baris yang statusnya berubah ke terminal
  (`cancelled`/`archived`) atau hard delete (`deleteDocument`,
  `deleteVisionMissionItem`): client mencerminkan status / menghapus
  mirror lokal.
- Baris yang **tidak boleh dilihat** pemanggil (scoping Member
  `assigned`, visibilitas dokumen) **tidak** dikirim — pull memakai
  filter yang sama dengan `list*` (§2.2 `gate2-backend.md`).
- Pull **tidak pernah** menimpa baris lokal yang punya outbox `pending`
  untuk entitas yang sama — baris itu ditandai dan dibiarkan menunggu
  hasil push (lihat §5).

## 4. Klasifikasi & resolusi konflik

### 4.1 Kapan konflik terjadi

Hanya di push, saat `base_version ≠ version` server. Pull tidak pernah
membuat konflik (pull hanya menerapkan data server ke baris tanpa outbox
pending).

### 4.2 Strategi default per jenis perubahan

| Jenis | Default | Keterangan |
|---|---|---|
| Field konten (judul, deskripsi, catatan, lokasi) | Field-level LWW | Field yang diubah client DAN tidak diubah server sejak `base_version` → diterapkan. Field yang diubah kedua belah pihak → server menang + konflik `open` tercatat |
| Perubahan status (mesin status) | Server menang | Transisi client ditolak → konflik `open` |
| Penugasan (`assignTask`, owner event/program) | Server menang | → konflik `open` |
| Publikasi | Tidak bisa offline | Operasi publish tidak masuk outbox |
| Cancel/archive | Terapkan bila server belum berubah; bila server sudah berubah → server menang | Cancel/archive idempotent |

**Cara server tahu "field diubah sejak `base_version`":** di MVP, server
tidak menyimpan riwayat per-field. Keputusan LWW memakai perbandingan
kasar: bila `version` server > `base_version`, seluruh op konten
dianggap berpotensi bertabrakan → **konflik `open`** dan user memilih
(keep server / keep client / merged). Ini konservatif dan jujur: tidak
ada klaim LWW per-field tanpa data per-field. Bila Gate 3 menambahkan
`field_versions` / riwayat per-field, LWW otomatis dapat diaktifkan
tanpa mengubah kontrak client. (Keputusan ini menggantikan LWW
"otomatis" di `gate2-backend.md` §5.6 — yang dimaksud di sana adalah
**arah** strateginya; implementasi MVP memakai konflik eksplisit.)

### 4.3 Penyelesaian (`syncResolveConflict`, Server Action)

```jsonc
// Input
{ "conflict_id": "uuid",
  "resolution": "keep_server | keep_client | merged",
  "merged_payload": { /* hanya bila merged; validasi Zod yang sama */ } }
// keep_client hanya diizinkan untuk field konten (bukan status/penugasan).
// keep_server: tutup konflik, mirror lokal = data server.
// merged: terapkan field gabungan (transaksi + version+1 + audit bila status terlibat).
```

- Guard §0.1 berlaku; `sync_conflicts.status` → `resolved_*` +
  `resolved_by`/`resolved_at`.
- Konflik `open` tidak memblokir sinkronisasi baris lain.
- Konflik tidak kedaluwarsa otomatis (tetap `open` sampai diselesaikan).

## 5. Mesin klien (SyncEngine) — perilaku

```
online? ── ya ──► outbox pending? ── ya ──► push (batch 50) ──► terapkan hasil
  │                       │                         │
  │                       └─ tidak ──► pull (debounce 2 dtk setelah Realtime / interval 60 dtk)
  │                                                   │
  └─ tidak ──► tulis lokal + outbox; tampilkan "Offline — N perubahan menunggu"
```

1. **Trigger push:** kembali online (`online` event) / interval 30 detik
   bila outbox tidak kosong / tombol "Sinkronkan sekarang" / sebelum
   menampilkan konflik.
2. **Trigger pull:** event Realtime workspace (debounce 2 detik) /
   interval 60 detik / setelah push sukses / saat membuka aplikasi.
3. **Retry push:** backoff eksponensial (1 dtk → 2 → 4 → 8 → maks 60 dtk);
   `attempts` naik tiap percobaan; setelah 10 gagal → status `error` +
   tampilkan ke user (bukan retry diam-diam tanpa batas).
4. **Penerapan pull:** upsert mirror; lewati baris dengan outbox pending
   (tandai `_sync_status='pending'`); terapkan tombstone.
5. **Penanda UI:** per baris `synced/pending/conflicted/error`; header
   "Terakhir disinkronkan HH:MM" + jumlah pending/konflik.
6. **Sebelum logout:** bila outbox pending > 0 → dialog peringatan
   ("Ada N perubahan belum tersinkron yang akan hilang") + tombol
   "Sinkronkan dulu" (best-effort push) / "Tetap keluar"
   (`gate2-backend.md` G2-Q12).

## 6. Keamanan & batas

- Endpoint sinkron menegakkan §0.1 yang sama (sesi → membership →
  kapabilitas → Zod → tenant-scoped → audit bila status berubah).
- Rate limit: 60 req/menit per user untuk push/pull (gabungan)
  (`gate2-backend.md` §1.6).
- Ukuran batch maks 50 op; ukuran payload maks 1 MB per request.
- `op_id` unik per workspace (`sync_operations` UNIQUE) — replay tidak
  menduplikasi efek.
- Realtime hanya pemicu pull; payload Realtime tidak diterapkan mentah
  ke mirror.
- Tidak ada sinkronisasi Space↔produksi (G1-R18 butir (c)).
- File dokumen, billing, audit log: tidak disinkronkan
  (`gate2-backend.md` §5.7).

## 7. Uji yang harus hijau (Gate 3/5)

1. Push saat offline → online: semua op diterapkan tepat sekali
   (idempotensi `op_id` — kirim batch yang sama 2× → efek 1×).
2. Konflik status: client ubah status dari `base_version` basi →
   `conflicted`, data server utuh, konflik tampil di UI, resolusi
   `keep_server`/`keep_client`/`merged` bekerja.
3. Pull watermark: perubahan server muncul di client; tombstone
   cancel/archive tercermin; tidak ada duplikasi.
4. Scoping: Member tidak menerima baris tugas orang lain lewat pull.
5. Logout menghapus `kadesa_local` (termasuk outbox) setelah peringatan.
6. Rate limit sinkron menolak burst (429 + `Retry-After`).
7. Realtime workspace A tidak memicu pull workspace B.
