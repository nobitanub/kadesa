-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0006: Seed sintetis (DEV/STAGING SAJA)
-- ============================================================================
-- Urutan   : 0006 dari 0006. Prasyarat: 0001–0005 sudah jalan.
-- PERINGATAN: JANGAN jalankan file ini di proyek PRODUKSI.
--   Produksi mulai dari kosong + empty state + panduan setup 3 langkah
--   (ADR 0005, G1-R15). Seed ini hanya untuk dev/staging.
-- Sumber   : Gate 1 §3.4 M-4 (seed sintetis baru, berlabel demo, sekali per
--            workspace baru; komposisi sama dengan seed v1.1), ADR 0005.
-- Aturan   : semua baris is_seed=true; tanggal RELATIF terhadap
--            workspaces.created_at (bukan tanggal absolut); idempoten
--            (dijalankan 2x tidak menggandakan data — dicek lewat slug).
--            Data Space TIDAK dimigrasi ke sini (M-1/M-2): seluruh teks
--            seed ditulis baru, generik, tanpa nama/klaim angka nyata.
-- Batasan  : memberships/profiles TIDAK di-seed — keduanya terikat
--            auth.users nyata (undangan + login sungguhan). Setelah seed,
--            buat akun Owner lewat Supabase Auth lalu jalankan
--            accept_invitation / buat membership Owner untuk workspace ini
--            secara manual di dev. Notifikasi & audit_logs juga tidak
--            di-seed (dibuat oleh aksi aplikasi, bukan data contoh).
--            Dokumen seed = metadata saja (storage_path NULL, tanpa file),
--            mengikuti pola Space; file nyata diunggah lewat alur Storage.
--            Workspace seed TIDAK diberi langganan (M-4: seed demo tidak
--            dibuat untuk workspace produksi berbayar).
-- KPI hari-1 yang diharapkan dari seed ini (Gate 1 §3.4 M-7, rumus WIB):
--   Agenda Hari Ini 2 · Tugas Aktif 6 · Tugas Terlambat 2 · Program
--   Berjalan 3 (program status 'active').
-- ============================================================================

do $$
declare
  v_base timestamptz;
  v_ws_id uuid;
  v_hari_ini date;
  v_prog_1 uuid; v_prog_2 uuid; v_prog_3 uuid; v_prog_4 uuid; v_prog_5 uuid;
  v_ev_1 uuid; v_ev_2 uuid;
  v_tugas uuid;
begin
  -- Idempoten: bila workspace demo sudah ada, berhenti tanpa mengubah apa pun.
  if exists (select 1 from public.workspaces where slug = 'desa-sukamaju-demo') then
    raise notice 'Seed sudah ada (slug desa-sukamaju-demo). Tidak ada baris yang ditambah.';
    return;
  end if;

  v_base := now();
  v_hari_ini := (v_base at time zone 'Asia/Jakarta')::date;

  -- Workspace demo (created_by = UUID sintetis penanda seed; BUKAN user nyata).
  insert into public.workspaces
    (name, slug, village_name, district_name, regency_name, province_name,
     timezone, notification_prefs, is_seed, sync_status, synced_at, created_by)
  values
    ('Desa Sukamaju (Demo)', 'desa-sukamaju-demo', 'Sukamaju', 'Sukamaju',
     'Sukamaju', 'Jawa Barat', 'Asia/Jakarta',
     '{"agenda_hari_ini": true, "tugas_terlambat": true, "pengingat_cicilan": true}'::jsonb,
     true, 'synced', v_base, '00000000-0000-0000-0000-000000000001')
  returning id into v_ws_id;

  -- Registry modul: Candidate aktif (default MVP), Governance tersedia/terkunci.
  insert into public.workspace_modules (workspace_id, module_key, status, activated_at)
  values
    (v_ws_id, 'candidate', 'active', v_base),
    (v_ws_id, 'governance', 'available', null);

  -- Profil calon (draft; email/telepon kosong = "Belum diisi"; foto NULL).
  -- Riwayat singkat = paragraf ke-2 biography (T-4).
  insert into public.candidate_profiles
    (workspace_id, public_name, biography, photo_path, public_email,
     public_phone, public_slug, slug_is_manual, publication_status,
     published_at, sync_status, synced_at)
  values
    (v_ws_id, 'Calon Contoh',
     'Calon kepala desa yang berkomitmen membangun desa melalui program yang terukur dan melibatkan warga.' || chr(10) || chr(10) ||
     'Sebelumnya aktif dalam kegiatan kemasyarakatan desa dan pendampingan kelompok usaha warga.',
     null, null, null, 'calon-contoh', false, 'draft', null,
     'synced', v_base);

  -- Visi (draft, 1 baris) + 3 misi (published), selaras dengan 5 program.
  insert into public.vision_mission_items
    (workspace_id, kind, title, body, sort_order, status, published_at, sync_status, synced_at)
  values
    (v_ws_id, 'vision', 'Visi',
     'Desa Sukamaju yang maju, sehat, dan mandiri, dengan pelayanan yang dekat dengan warga.',
     0, 'draft', null, 'synced', v_base),
    (v_ws_id, 'mission', 'Infrastruktur dan lingkungan',
     'Membangun infrastruktur dan lingkungan desa yang terawat dan berkelanjutan.',
     1, 'published', v_base, 'synced', v_base),
    (v_ws_id, 'mission', 'Kesehatan warga',
     'Meningkatkan layanan kesehatan warga hingga ke tingkat dusun.',
     2, 'published', v_base, 'synced', v_base),
    (v_ws_id, 'mission', 'Ekonomi dan pendidikan',
     'Menggerakkan ekonomi dan pendidikan warga melalui kelompok usaha dan kegiatan belajar.',
     3, 'published', v_base, 'synced', v_base);

  -- 5 program: 3 active (Berjalan), 1 planned, 1 idea.
  insert into public.programs
    (workspace_id, title, description, category, status, owner_user_id,
     start_date, end_date, is_seed, sync_status, synced_at)
  values
    (v_ws_id, 'Perbaikan jalan dusun', 'Perbaikan jalan penghubung antar dusun secara bertahap.', 'Infrastruktur', 'active', null, v_hari_ini - 30, v_hari_ini + 60, true, 'synced', v_base),
    (v_ws_id, 'Posyandu keliling', 'Layanan posyandu keliling ke setiap dusun setiap bulan.', 'Kesehatan', 'active', null, v_hari_ini - 14, v_hari_ini + 90, true, 'synced', v_base),
    (v_ws_id, 'Pelatihan usaha warga', 'Pelatihan pengelolaan usaha kecil untuk kelompok warga.', 'Ekonomi & UMKM', 'active', null, v_hari_ini - 7, v_hari_ini + 45, true, 'synced', v_base),
    (v_ws_id, 'Perpustakaan desa', 'Penataan koleksi bacaan dan jadwal buka perpustakaan desa.', 'Pendidikan', 'planned', null, v_hari_ini + 14, v_hari_ini + 120, true, 'synced', v_base),
    (v_ws_id, 'Bank sampah dusun', 'Gagasan pengelolaan sampah terpilah di tingkat dusun.', 'Lingkungan', 'idea', null, null, null, true, 'synced', v_base);

  -- Ambil id program per judul (dipakai relasi tugas/agenda).
  select id into v_prog_1 from public.programs where workspace_id = v_ws_id and title = 'Perbaikan jalan dusun';
  select id into v_prog_2 from public.programs where workspace_id = v_ws_id and title = 'Posyandu keliling';
  select id into v_prog_3 from public.programs where workspace_id = v_ws_id and title = 'Pelatihan usaha warga';
  select id into v_prog_4 from public.programs where workspace_id = v_ws_id and title = 'Perpustakaan desa';
  select id into v_prog_5 from public.programs where workspace_id = v_ws_id and title = 'Bank sampah dusun';

  -- 5 agenda: 2 HARI INI, 1 besok, 1 lusa+2, 1 kemarin (completed).
  insert into public.events
    (workspace_id, title, description, location_text, starts_at, ends_at,
     status, owner_user_id, program_id, participants, notes, is_seed, sync_status, synced_at)
  values
    (v_ws_id, 'Musyawarah dusun', 'Musyawarah warga dusun membahas jadwal perbaikan jalan.', 'Balai dusun',
     (v_hari_ini + time '09:00') at time zone 'Asia/Jakarta', (v_hari_ini + time '11:00') at time zone 'Asia/Jakarta',
     'confirmed', null, v_prog_1, '[{"nama": "Tim A"}, {"nama": "Tim B"}]'::jsonb, null, true, 'synced', v_base),
    (v_ws_id, 'Kunjungan posyandu', 'Kunjungan layanan posyandu keliling dusun kedua.', 'Posyandu dusun',
     (v_hari_ini + time '13:00') at time zone 'Asia/Jakarta', (v_hari_ini + time '15:00') at time zone 'Asia/Jakarta',
     'planned', null, v_prog_2, '[]'::jsonb, null, true, 'synced', v_base),
    (v_ws_id, 'Rapat persiapan pelatihan', 'Rapat persiapan materi dan jadwal pelatihan usaha warga.', 'Balai desa',
     ((v_hari_ini + 1) + time '10:00') at time zone 'Asia/Jakarta', ((v_hari_ini + 1) + time '12:00') at time zone 'Asia/Jakarta',
     'planned', null, v_prog_3, '[]'::jsonb, null, true, 'synced', v_base),
    (v_ws_id, 'Survei lokasi perpustakaan', 'Survei ruangan dan kebutuhan awal perpustakaan desa.', 'Balai desa',
     ((v_hari_ini + 3) + time '09:00') at time zone 'Asia/Jakarta', ((v_hari_ini + 3) + time '10:30') at time zone 'Asia/Jakarta',
     'planned', null, v_prog_4, '[]'::jsonb, null, true, 'synced', v_base),
    (v_ws_id, 'Rapat koordinasi tim', 'Rapat koordinasi mingguan tim inti.', 'Balai desa',
     ((v_hari_ini - 1) + time '16:00') at time zone 'Asia/Jakarta', ((v_hari_ini - 1) + time '17:00') at time zone 'Asia/Jakarta',
     'completed', null, null, '[]'::jsonb, 'Membahas jadwal minggu berjalan.', true, 'synced', v_base);

  -- 6 tugas aktif: 2 TERLAMBAT (due_at < hari ini), 4 mendatang.
  -- due_at disimpan timestamptz; "terlambat" = due_at < hari ini (WIB), M-7.
  insert into public.tasks
    (workspace_id, title, description, status, priority, assignee_user_id,
     created_by, due_at, program_id, event_id, is_seed, sync_status, synced_at)
  values
    (v_ws_id, 'Minta penawaran harga paving blok', 'Meminta penawaran harga paving blok ke penyedia setempat.', 'todo', 'high', null, null, (v_hari_ini - 1 + time '17:00') at time zone 'Asia/Jakarta', v_prog_1, null, true, 'synced', v_base),
    (v_ws_id, 'Susun daftar hadir musyawarah', 'Menyiapkan daftar hadir untuk musyawarah dusun.', 'in_progress', 'normal', null, null, (v_hari_ini - 2 + time '17:00') at time zone 'Asia/Jakarta', v_prog_1, null, true, 'synced', v_base),
    (v_ws_id, 'Hubungi kader posyandu', 'Menghubungi kader posyandu untuk jadwal kunjungan.', 'todo', 'normal', null, null, (v_hari_ini + time '17:00') at time zone 'Asia/Jakarta', v_prog_2, null, true, 'synced', v_base),
    (v_ws_id, 'Siapkan materi pelatihan', 'Menyiapkan materi pelatihan pengelolaan usaha kecil.', 'in_progress', 'high', null, null, (v_hari_ini + 2 + time '17:00') at time zone 'Asia/Jakarta', v_prog_3, null, true, 'synced', v_base),
    (v_ws_id, 'Foto kondisi jalan rusak', 'Mendokumentasikan kondisi jalan sebelum perbaikan.', 'todo', 'low', null, null, (v_hari_ini + 3 + time '17:00') at time zone 'Asia/Jakarta', v_prog_1, null, true, 'synced', v_base),
    (v_ws_id, 'Catat kebutuhan perpustakaan', 'Mencatat kebutuhan buku dan rak perpustakaan desa.', 'todo', 'normal', null, null, (v_hari_ini + 5 + time '17:00') at time zone 'Asia/Jakarta', v_prog_4, null, true, 'synced', v_base);

  -- Riwayat status awal untuk ke-6 tugas (from_status NULL = dibuat).
  insert into public.task_status_history (workspace_id, task_id, from_status, to_status, changed_by, changed_at)
  select v_ws_id, t.id, null, t.status, null, v_base
  from public.tasks t where t.workspace_id = v_ws_id and t.is_seed = true;

  -- 6 dokumen (metadata saja, storage_path NULL — file belum diunggah).
  -- Kategori: Identitas 1, Program 1, Agenda/Notulen 2, Surat 1, Lainnya 1,
  -- Visi-misi 0 (angka jujur, R-12-08). Visibilitas default private.
  insert into public.documents
    (workspace_id, title, category, storage_path, mime_type, size_bytes,
     visibility, note, file_hash, uploaded_by, is_seed, sync_status, synced_at)
  values
    (v_ws_id, 'Kartu identitas (contoh)', 'Identitas', null, 'application/pdf', 184320, 'private', 'Metadata contoh — file tidak diunggah ke server.', null, null, true, 'synced', v_base),
    (v_ws_id, 'Rencana program jalan dusun', 'Program', null, 'application/pdf', 256000, 'team', 'Metadata contoh — file tidak diunggah ke server.', null, null, true, 'synced', v_base),
    (v_ws_id, 'Notulen musyawarah dusun', 'Agenda/Notulen', null, 'application/pdf', 98304, 'team', 'Metadata contoh — file tidak diunggah ke server.', null, null, true, 'synced', v_base),
    (v_ws_id, 'Jadwal kegiatan posyandu', 'Agenda/Notulen', null, 'text/csv', 12288, 'team', 'Metadata contoh — file tidak diunggah ke server.', null, null, true, 'synced', v_base),
    (v_ws_id, 'Surat undangan rapat tim', 'Surat', null, 'application/pdf', 65536, 'private', 'Metadata contoh — file tidak diunggah ke server.', null, null, true, 'synced', v_base),
    (v_ws_id, 'Panduan tim (contoh)', 'Lainnya', null, 'text/plain', 8192, 'team', 'Metadata contoh — file tidak diunggah ke server.', null, null, true, 'synced', v_base);

  raise notice 'Seed sintetis selesai. Workspace demo: % (slug desa-sukamaju-demo).', v_ws_id;
end $$;

-- ============================================================================
-- Akhir 0006. Baris seed: 1 workspace, 2 workspace_modules, 1 profil,
-- 1 visi + 3 misi, 5 program, 5 agenda, 6 tugas (+6 riwayat status),
-- 6 dokumen. Semua is_seed=true.
-- ============================================================================
