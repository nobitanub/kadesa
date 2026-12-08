-- Rollback 0007 — hapus tabel sinkron, kolom version, indeks tarik, dan
-- trigger tombstone.
-- PERINGATAN: menghapus SELURUH jejak idempotensi push (sync_operations),
-- konflik yang diawetkan (sync_conflicts), dan tombstone hapus
-- (sync_tombstones). Perangkat offline yang belum sinkron akan kehilangan
-- kemampuan mendeteksi hapus keras dalam jendela 30 hari — setelah
-- rollback, perangkat itu wajib tarik penuh. Hanya jalankan di dev/staging
-- sebelum ada data nyata; JANGAN rollback 0007 bila sudah ada perangkat
-- klien yang mengandalkan sinkronisasi tanpa rencana migrasi ulang.
-- Urutan: trigger tombstone dulu, lalu tabel sinkron (konflik → tombstone
-- → operasi), lalu indeks tarik, lalu kolom version, terakhir fungsi.
-- Kolom version dihapus — bila migrasi 0007 dijalankan ulang, semua baris
-- kembali ke version = 1 dan perangkat harus tarik penuh.

drop trigger if exists trg_documents_sync_tombstone on public.documents;
drop trigger if exists trg_vision_mission_items_sync_tombstone on public.vision_mission_items;

drop table if exists public.sync_conflicts cascade;
drop table if exists public.sync_tombstones cascade;
drop table if exists public.sync_operations cascade;

drop index if exists idx_documents_ws_updated_at;
drop index if exists idx_vision_mission_items_ws_updated_at;
drop index if exists idx_tasks_ws_updated_at;
drop index if exists idx_events_ws_updated_at;
drop index if exists idx_programs_ws_updated_at;

alter table public.tasks drop column if exists version;
alter table public.events drop column if exists version;
alter table public.programs drop column if exists version;
alter table public.vision_mission_items drop column if exists version;
alter table public.candidate_profiles drop column if exists version;

drop function if exists public.record_sync_tombstone();
