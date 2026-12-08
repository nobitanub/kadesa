-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0007: Mesin sinkron offline-first
-- ============================================================================
-- Urutan   : 0007 dari 0007 (terakhir Gate 2). Prasyarat: 0001–0006 sudah jalan.
-- Sumber   : ADR 0010 (offline-first sync, G1-R18), protokol sinkron Gate 2
--            (gate2-backend-sync-protocol.md), DATA_MODEL.md, ADR 0004 (RLS).
-- Penyimpangan penomoran dari ADR 0010 yang disengaja, dicatat di sini:
-- ADR 0010 mengusulkan tiga migrasi terpisah — 0006-sync (kolom version),
-- 0007-sync-ops (sync_operations), 0008-sync-tombstones (sync_tombstones).
-- Penomoran kanonik Gate 2 adalah 0001–0007 (0004 billing_manual menggeser
-- RLS+Storage ke 0005 dan seed ke 0006, lihat README.md §1), sehingga
-- ketiga bagian itu digabung ke SATU file ini: 0007_sync.sql. Isi ADR 0010
-- tidak berubah, hanya nomornya. sync_conflicts (protokol §4) ikut di sini.
-- Catatan  : RLS + policy disertakan dalam migrasi yang sama dengan tabel
--            (ADR 0004). Tidak ada secret/key di file ini. Service-role key
--            TIDAK PERNAH dipakai di migrasi ini.
-- Prinsip  : Supabase sumber kebenaran; konflik TIDAK PERNAH menimpa salinan
--            lokal diam-diam (salinan yang kalah diawetkan di sync_conflicts);
--            hapus keras meninggalkan tombstone 30 hari; setiap operasi push
--            idempoten lewat client_op_id.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- (a) Kolom version — optimistic concurrency di tabel domain.
-- ADR 0010 §3/§8: version naik +1 di setiap UPDATE server (mutasi bisnis).
-- Kolom ini BELUM ada di 0001–0006 (yang ada hanya version_number di
-- subscription_price_versions, 0004 — itu versi harga, bukan ini).
-- Ditambahkan ke 5 tabel domain yang disinkronkan: candidate_profiles,
-- vision_mission_items, programs, events, tasks. workspaces TIDAK diberi
-- version (pengaturan workspace tidak pernah diubah offline, ADR 0010 §7);
-- documents TIDAK diberi version (metadata dokumen tidak disinkronkan
-- offline, ADR 0010 §7 — dokumen hanya meninggalkan tombstone bila
-- dihapus keras, lihat (f) di bawah).
-- PENTING: version dinaikkan SECARA EKSPLISIT oleh jalur mutasi server
-- pada setiap mutasi bisnis (Route Handler syncPush maupun Server Action
-- biasa) — TIDAK ada trigger auto-bump di sini, supaya update penanda
-- hasil sinkron (sync_status /
-- synced_at) tidak menaikkan version dan membuat base_version client
-- yang baru diterima langsung basi di tarik berikutnya.
-- ----------------------------------------------------------------------------
alter table public.candidate_profiles
  add column if not exists version integer not null default 1 check (version >= 1);
alter table public.vision_mission_items
  add column if not exists version integer not null default 1 check (version >= 1);
alter table public.programs
  add column if not exists version integer not null default 1 check (version >= 1);
alter table public.events
  add column if not exists version integer not null default 1 check (version >= 1);
alter table public.tasks
  add column if not exists version integer not null default 1 check (version >= 1);

-- ----------------------------------------------------------------------------
-- (b) Indeks tarik (pull watermark) — ADR 0010 §5/§8, protokol §3.
-- syncPull memakai UNION ALL per tabel dengan filter
-- (updated_at, id) > (since_updated_at, since_id) + ORDER BY updated_at, id.
-- candidate_profiles tidak butuh indeks ini (satu baris per workspace,
-- workspace_id sudah unique); documents ikut karena tombstone pull
-- menyaring perubahan dokumen juga.
-- ----------------------------------------------------------------------------
create index if not exists idx_programs_ws_updated_at
  on public.programs (workspace_id, updated_at, id);
create index if not exists idx_events_ws_updated_at
  on public.events (workspace_id, updated_at, id);
create index if not exists idx_tasks_ws_updated_at
  on public.tasks (workspace_id, updated_at, id);
create index if not exists idx_vision_mission_items_ws_updated_at
  on public.vision_mission_items (workspace_id, updated_at, id);
create index if not exists idx_documents_ws_updated_at
  on public.documents (workspace_id, updated_at, id);

-- ----------------------------------------------------------------------------
-- (c) sync_operations — jejak idempotensi push (outbox sisi server).
-- Satu baris per operasi yang DIPROSES server (transaksi per op, protokol
-- §2). op_id client (client_op_id, UUID v4 yang dibuat sekali di perangkat
-- dan tidak berubah saat retry) adalah kunci idempotensi end-to-end:
-- UNIQUE (workspace_id, client_op_id) — replay batch yang sama
-- mengembalikan hasil tersimpan tanpa menggandakan efek.
-- FIFO adalah sifat pengiriman client (outbox IndexedDB, urutan per
-- entitas mengikuti dependensi program → agenda/tugas); server memproses
-- op dalam urutan batch diterima dan mencatatnya di sini. Tabel ini BUKAN
-- antrean yang dibaca client — client tidak pernah query tabel ini.
-- result_detail menyimpan hasil per op (server_version, reason,
-- conflict_id) supaya replay mengembalikan hasil yang sama persis.
-- Retensi 90 hari (ADR 0010 §8): dibersihkan job terjadwal server-side,
-- BUKAN lewat aplikasi — data ini bukan audit log pengguna.
-- Tulis/baca server-only (ADR 0010 §8): RLS aktif + policy USING (false)
-- untuk peran aplikasi; Route Handler syncPush memakai service-role di
-- sisi server. Tidak ada policy INSERT/UPDATE/DELETE untuk peran aplikasi.
-- ----------------------------------------------------------------------------
create table if not exists public.sync_operations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Pengirim operasi (dari sesi Server Action; nullable seperti
  -- audit_logs.actor_user_id — baris selalu ditulis dengan user, tapi
  -- kolom tidak boleh menggagalkan tulis bila sesi tidak tersedia).
  user_id uuid,
  -- op_id client (UUID v4). Unik per workspace: op yang sama tidak boleh
  -- diproses dua kali di workspace yang sama.
  client_op_id text not null,
  -- Jenis entitas (allowlist = entity_type protokol §2).
  entity text not null check (entity in (
    'task', 'event', 'program', 'document_meta',
    'vision_mission_item', 'candidate_profile')),
  -- ID baris versi client (entity_local_id protokol §2): UUID yang dibuat
  -- client, stabil selamanya; sama dengan id server bila baris sudah ada
  -- di server. Selalu ada — setiap op membawa local id.
  entity_id uuid not null,
  -- ID server baris (entity_server_id protokol §2): diisi setelah op
  -- 'create' diterapkan; null untuk op yang ditolak sebelum pemetaan.
  entity_server_id uuid,
  -- Aksi (operation protokol §2).
  action text not null check (action in (
    'create', 'update', 'change_status', 'cancel', 'archive')),
  -- version server terakhir yang dilihat client saat op dibuat; null
  -- untuk 'create' (belum ada versi server).
  base_version int,
  -- Hasil pemrosesan (status protokol §2).
  result text not null check (result in ('applied', 'conflicted', 'rejected')),
  -- Detail hasil: { server_version, reason, conflict_id } — dipakai
  -- untuk mengembalikan hasil tersimpan saat replay op yang sama.
  result_detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (workspace_id, client_op_id)
);
-- Retensi/cleanup 90 hari menyaring created_at.
create index if not exists idx_sync_operations_created_at
  on public.sync_operations (created_at);
-- Daftar op per workspace terurut waktu (audit/debug server-side).
create index if not exists idx_sync_operations_ws_created
  on public.sync_operations (workspace_id, created_at desc);

alter table public.sync_operations enable row level security;
-- Server-only: tidak ada akses langsung peran aplikasi (baca/tulis hanya
-- lewat Route Handler syncPush dengan service-role di sisi server).
create policy sync_operations_server_only on public.sync_operations
  for all using (false) with check (false);

-- Append-only: larang UPDATE/DELETE lewat trigger (lapis kedua setelah RLS
-- yang memang tidak memberi policy tulis apa pun untuk peran aplikasi).
-- Fungsi forbid_audit_mutation() dari 0001 dipakai ulang.
create trigger trg_sync_operations_immutable
  before update or delete on public.sync_operations
  for each row execute function public.forbid_audit_mutation();

-- ----------------------------------------------------------------------------
-- (d) sync_conflicts — salinan lokal yang kalah konflik, DIAWETKAN.
-- ADR 0010 §2/§6 + protokol §4: bila push kalah (base_version != version
-- server), versi server yang dipakai untuk tampilan, dan salinan lokal
-- disimpan di sini — TIDAK PERNAH dibuang diam-diam. UI menawarkan
-- "Terapkan ulang sebagai edit baru" (keep_client / merged) atau
-- "Buang salinanku" (discarded). Konflik tidak kedaluwarsa otomatis:
-- tetap 'open' sampai diselesaikan lewat syncResolveConflict.
-- Satu konflik 'open' per baris entitas (partial unique index): push
-- berikutnya atas baris yang sama tidak menumpuk baris konflik baru
-- selama yang lama masih open (protokol §2 butir 4).
-- client_payload = salinan lokal yang kalah (wajib ada, tidak boleh null);
-- server_snapshot = salinan server saat konflik (untuk UI bandingkan).
-- ----------------------------------------------------------------------------
create table if not exists public.sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  entity text not null check (entity in (
    'task', 'event', 'program', 'document_meta',
    'vision_mission_item', 'candidate_profile')),
  -- ID baris yang berkonflik (local id client; = id server bila baris
  -- sudah ada di server).
  entity_id uuid not null,
  -- ID server baris bila masih ada (null bila baris sudah dihapus server
  -- — konflik 'deleted_on_server').
  entity_server_id uuid,
  -- op_id client yang memicu konflik (untuk menautkan ke sync_operations).
  client_op_id text,
  -- version yang dilihat client saat edit dibuat (null untuk 'create').
  base_version int,
  -- version server saat konflik terjadi.
  server_version int,
  -- Klasifikasi (protokol §4.2): 'version_mismatch' |
  -- 'status_changed_on_server' | 'deleted_on_server' |
  -- 'forbidden_transition' (mesin status menolak).
  reason text,
  -- Salinan lokal yang kalah — diawetkan utuh, tidak pernah ditimpa.
  client_payload jsonb not null default '{}'::jsonb,
  -- Salinan server saat konflik (nullable — tidak ada bila baris sudah
  -- dihapus server).
  server_snapshot jsonb,
  -- Status (protokol §4.3): open sampai diselesaikan; 'discarded' =
  -- pengguna memilih "Buang salinanku".
  status text not null default 'open' check (status in (
    'open', 'resolved_keep_server', 'resolved_keep_client',
    'resolved_merged', 'discarded')),
  -- Pengguna yang edit lokalnya kalah (dari sesi syncPush).
  created_by uuid,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_sync_conflicts_updated_at
  before update on public.sync_conflicts
  for each row execute function public.set_updated_at();
-- Tepat satu konflik 'open' per baris entitas.
create unique index if not exists uq_sync_conflicts_one_open
  on public.sync_conflicts (workspace_id, entity, entity_id)
  where status = 'open';
-- Daftar konflik per workspace (open dulu, terbaru dulu).
create index if not exists idx_sync_conflicts_ws_status
  on public.sync_conflicts (workspace_id, status, created_at desc);

alter table public.sync_conflicts enable row level security;
-- Baca: anggota aktif workspace (UI konflik menampilkan daftar konflik
-- workspace; Server Action syncResolveConflict menegakkan kepemilikan
-- per konflik bila diperlukan).
create policy sync_conflicts_select on public.sync_conflicts
  for select using (public.is_active_member(workspace_id));
-- Ubah (resolusi): Owner/Admin/Editor/Coordinator, atau pengguna yang
-- edit lokalnya kalah (created_by). Server Action hanya mengubah kolom
-- status/resolved_by/resolved_at — client_payload/server_snapshot tidak
-- pernah diubah setelah dibuat (salinan yang diawetkan).
create policy sync_conflicts_update on public.sync_conflicts
  for update using (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator')
    or created_by = auth.uid()
  )
  with check (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator')
    or created_by = auth.uid()
  );
-- INSERT server-only (tidak ada policy INSERT untuk peran aplikasi):
-- konflik ditulis oleh pemrosesan syncPush, bukan oleh client.
-- Tidak ada policy DELETE: konflik diselesaikan (status), bukan dihapus.

-- ----------------------------------------------------------------------------
-- (e) sync_tombstones — jejak hapus keras untuk tarik (pull).
-- ADR 0010 §5/§8 + protokol §3: hapus keras tidak bisa dideteksi dari
-- updated_at karena barisnya hilang, maka server menyimpan tombstone
-- (workspace_id, entity, entity_id, deleted_at) selama 30 HARI.
-- syncPull menyertakan tombstone dalam jendela itu; client yang sudah
-- >30 hari tidak sinkron wajib tarik penuh (reset lokal workspace itu).
-- Retensi 30 hari: dibersihkan job terjadwal server-side (service-role),
-- BUKAN lewat aplikasi. Di Gate 2 hanya dua entitas yang bisa dihapus
-- keras (G1-R12): documents dan vision_mission_items — tombstone untuk
-- keduanya ditulis OTOMATIS oleh trigger (f) di bawah, bukan oleh
-- Server Action, supaya hapus langsung (policy documents_delete /
-- vision_mission_items_delete) tidak pernah lupa meninggalkan jejak.
-- Allowlist entity sama dengan tabel sinkron lain; entitas lain belum
-- menulis tombstone di Gate 2 (tugas/agenda/program dihapus lewat status
-- terminal, bukan hard delete — status itu terbaca lewat pull biasa).
-- Tulis/baca server-only: client membaca tombstone hanya lewat syncPull,
-- tidak lewat query langsung (ADR 0010 §8).
-- ----------------------------------------------------------------------------
create table if not exists public.sync_tombstones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  entity text not null check (entity in (
    'task', 'event', 'program', 'document_meta',
    'vision_mission_item', 'candidate_profile')),
  entity_id uuid not null,
  deleted_by uuid,
  deleted_at timestamptz not null default now(),
  unique (workspace_id, entity, entity_id)
);
-- Tarik tombstone per workspace dalam jendela retensi + cleanup 30 hari.
create index if not exists idx_sync_tombstones_ws_deleted
  on public.sync_tombstones (workspace_id, deleted_at desc);

alter table public.sync_tombstones enable row level security;
-- Server-only: tidak ada akses langsung peran aplikasi (baca/tulis hanya
-- lewat Server Action syncPull / trigger (f) dengan service-role di sisi
-- server, dan job retensi terjadwal).
create policy sync_tombstones_server_only on public.sync_tombstones
  for all using (false) with check (false);

-- ----------------------------------------------------------------------------
-- (f) Trigger tombstone otomatis — hapus keras meninggalkan jejak.
-- SECURITY DEFINER supaya insert tombstone berhasil apa pun peran yang
-- menghapus (hapus dokumen/misi bisa lewat policy peran aplikasi langsung,
-- bukan hanya Server Action — RLS sync_tombstones menolak tulis peran
-- aplikasi, jadi trigger biasa akan menggagalkan DELETE itu sendiri).
-- search_path dikunci ke public (pola fungsi SECURITY DEFINER 0001).
-- on conflict: hapus-ulang baris yang sama memperbarui deleted_at
-- (tombstone tetap satu per baris entitas).
-- ----------------------------------------------------------------------------
create or replace function public.record_sync_tombstone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.sync_tombstones
    (workspace_id, entity, entity_id, deleted_by, deleted_at)
  values (
    old.workspace_id,
    case tg_table_name
      when 'documents' then 'document_meta'
      when 'vision_mission_items' then 'vision_mission_item'
    end,
    old.id,
    auth.uid(),
    now()
  )
  on conflict (workspace_id, entity, entity_id)
  do update set deleted_at = excluded.deleted_at,
                deleted_by = excluded.deleted_by;
  return old;
end;
$$;
revoke execute on function public.record_sync_tombstone() from anon;

drop trigger if exists trg_documents_sync_tombstone on public.documents;
create trigger trg_documents_sync_tombstone
  after delete on public.documents
  for each row execute function public.record_sync_tombstone();
drop trigger if exists trg_vision_mission_items_sync_tombstone on public.vision_mission_items;
create trigger trg_vision_mission_items_sync_tombstone
  after delete on public.vision_mission_items
  for each row execute function public.record_sync_tombstone();

-- ----------------------------------------------------------------------------
-- (g) Penegasan akhir 0007: ketiga tabel sinkron WAJIB ber-RLS.
-- Mengikuti pola penegasan akhir 0005 (blok ini GAGAL bila ada yang
-- belum ber-RLS, supaya migrasi tidak dinyatakan selesai setengah jalan).
-- ----------------------------------------------------------------------------
do $$
declare
  v_tanpa_rls text;
begin
  select string_agg(c.relname, ', ') into v_tanpa_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and c.relname in ('sync_operations', 'sync_conflicts', 'sync_tombstones')
    and c.relrowsecurity = false;
  if v_tanpa_rls is not null then
    raise exception 'RLS belum aktif pada tabel sinkron: %', v_tanpa_rls;
  end if;
  raise notice 'Pemeriksaan RLS 0007 lolos: sync_operations, sync_conflicts, sync_tombstones sudah ber-RLS.';
end $$;

-- ============================================================================
-- Akhir 0007. Tabel baru: sync_operations, sync_conflicts, sync_tombstones
-- (3 tabel). Kolom version ditambahkan ke 5 tabel domain. Indeks tarik
-- (workspace_id, updated_at) ditambahkan ke 5 tabel. Trigger tombstone
-- otomatis di documents + vision_mission_items.
-- Total kumulatif: 32 tabel (29 + 3). RLS aktif 32/32.
-- Urutan eksekusi lengkap 0001 → 0007 selesai di sini (0006 seed hanya
-- dev/staging dan sudah dijalankan sebelum 0007 bila dipakai).
-- Catatan implementasi (Gate 3): syncPush/syncPull (Route Handler),
-- job retensi terjadwal (sync_operations 90 hari, sync_tombstones 30 hari),
-- UI konflik (sync_conflicts), dan modul client lib/sync/ (outbox IndexedDB).
-- ============================================================================
