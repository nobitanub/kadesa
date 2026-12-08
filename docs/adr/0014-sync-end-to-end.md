# ADR 0014 — Sinkron End-to-End

- **Status:** Diterima (Gate 3, 2026-12-08)
- **Konteks:** Offline-first (G1-R18, amandemen ADR 0003): Supabase
  sumber kebenaran; IndexedDB salinan kerja/antrean per workspace.
  Gate 2 hanya fondasi (tipe + antrean + status); Gate 3 menyelesaikan
  push/pull + konflik + job retensi.
- **Keputusan:**
  - Transport: Route Handlers `/api/sync/push` (POST, 207 multi-status,
    ≤50 op / ≤1 MB) dan `/api/sync/pull` (GET, watermark
    `(updated_at, id)`, limit ≤200). TIDAK ADA Server Action batch.
  - Idempotensi push: `sync_operations (workspace_id, client_op_id)`
    unique — op yang sudah diproses mengembalikan hasil tersimpan.
  - Optimistic concurrency: `base_version` ≠ `version` server →
    `conflicted` + baris terbuka di `sync_conflicts` (satu per
    entity). Resolusi: keep-server / keep-client (hanya field konten) /
    merged — server-menang + salinan diawetkan (G3-R11).
  - Hanya task/event/program yang bisa diterapkan offline (G3-R10);
    `document_meta`/`vision_mission_item`/`candidate_profile` ditolak
    `not_syncable_offline`.
  - Pull: tombstone ≤30 hari; purge malas per workspace (LIMIT 200);
    baris lokal dengan outbox pending TIDAK DITIMPA hasil pull.
  - Realtime hanya pemicu pull ulang — payload Realtime TIDAK diterapkan
    mentah ke mirror lokal.
  - IndexedDB v2: store `sync_outbox`, `local_mirror`, `sync_state`
    (watermark), `members_cache` (read-only). Mirror tidak menyimpan
    token, isi dokumen, billing, audit, atau kontak warga.
  - Orphan-cleanup saat login (G3-R03): database workspace yang bukan
    anggota aktif dihapus, KECUALI yang punya outbox pending milik
    pengguna saat ini.
  - Retensi: tombstone 30 hari, `sync_operations` 90 hari, kunci
    rate-limit 24 jam — job `POST /api/jobs/retention` (Bearer
    `CRON_SECRET`, bounded LIMIT 1000, idempotent). Penjadwalan = Gate 6.
  - Logout: `LogoutButton` memperingatkan bila outbox pending >0
    ("Sinkronkan dulu" best-effort push + "Tetap keluar"); opsi pindah
    pembersihan ke server-side DITOLAK karena server tidak bisa menghapus
    IndexedDB.
