-- Rollback 0002 — hapus 7 tabel Modul Calon.
-- PERINGATAN: menghapus SEMUA data program/agenda/tugas/dokumen/profil.
-- Hanya jalankan di dev/staging sebelum ada data nyata.
-- Urutan: anak (riwayat, tugas) dulu, baru induk.

drop table if exists public.task_status_history cascade;
drop table if exists public.documents cascade;
drop table if exists public.tasks cascade;
drop table if exists public.events cascade;
drop table if exists public.programs cascade;
drop table if exists public.vision_mission_items cascade;
drop table if exists public.candidate_profiles cascade;
drop function if exists public.record_task_status_change() cascade;
