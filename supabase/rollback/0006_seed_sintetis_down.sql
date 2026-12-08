-- Rollback 0006 — hapus seed sintetis (dev/staging saja).
-- Hanya menghapus baris seed workspace demo (slug desa-sukamaju-demo).
-- Baris non-seed TIDAK tersentuh. Jalankan di SQL Editor bila seed salah
-- atau ingin mengulang seed dari awal (lalu jalankan lagi 0006).
-- PERINGATAN: jangan jalankan di produksi (produksi tidak punya seed).

delete from public.task_status_history
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.documents
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.tasks
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.events
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.programs
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.vision_mission_items
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.candidate_profiles
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.workspace_modules
where workspace_id in (select id from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true);
delete from public.workspaces where slug = 'desa-sukamaju-demo' and is_seed = true;
