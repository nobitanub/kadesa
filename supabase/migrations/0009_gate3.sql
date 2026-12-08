-- ============================================================================
-- Kadesa — Gate 3 — Migrasi 0009: fondasi backend Gate 3
-- ============================================================================
-- Urutan   : 0009, dijalankan SETELAH 0001–0008, satu per satu di SQL Editor.
-- Sumber   : gate3-architecture.md §4 (A3), keputusan G3-R01–R06, R09, R23.
-- Isi      : (1) pre-flight; (2) platform_admins; (3) rate_limit_counters;
--            (4) kolom billing yang hilang (V-3); (5) kolom invitations
--            (email + status declined); (6) profiles FK + active_workspace_id;
--            (7) trigger handle_new_user + backfill; (8) seed trigger
--            workspace_modules + backfill; (9) perbaikan trigger tombstone
--            (guard EXISTS, G3-R02); (10) Realtime publication;
--            (11) penegasan akhir;
--            (12) AMENDEMEN PERBAIKAN KEAMANAN Gate 3 (audit S-01..S-16):
--            platform_audit_logs, kolom proof_upload_requested_at,
--            accept_invitation diperketat, RPC transfer_workspace_ownership,
--            RLS setingkat baris (tasks/events/history), trigger guard
--            publish, policy Storage dokumen berbasis visibility,
--            FK platform_admins.granted_by, REVOKE seed_workspace_modules,
--            penanda seed workspace_modules untuk rollback yang tepat.
-- TIDAK    : tidak mengubah 0001–0008; tidak ada seed data demo/fiksi;
--            tidak ada tabel resident_contacts; tidak ada pg_cron;
--            tidak ada perubahan enum status (V-4/G3-R12).
-- Catatan  : TIDAK ada secret/key di file ini. Seed platform_admins TIDAK
--            di migrasi ini — dibuat manual oleh nobi (minimal 2 orang,
--            checklist §11.2 arsitektur).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- (1) Pre-flight check — gagal bila prasyarat 0001–0008 belum live.
-- ----------------------------------------------------------------------------
do $$
declare
  v_table_count int;
  v_rls_bad text;
  v_bucket_count int;
begin
  select count(*) into v_table_count
  from pg_tables where schemaname = 'public';
  if v_table_count < 32 then
    raise exception 'Pre-flight 0009 gagal: hanya % tabel public (butuh >= 32 dari 0001–0008). Jalankan 0001–0008 dulu.', v_table_count;
  end if;

  if to_regclass('public.gate2_rls_status') is null then
    raise exception 'Pre-flight 0009 gagal: view public.gate2_rls_status tidak ada (0005 belum jalan).';
  end if;
  select string_agg(table_name, ', ') into v_rls_bad
  from public.gate2_rls_status where rls_enabled = false;
  if v_rls_bad is not null then
    raise exception 'Pre-flight 0009 gagal: tabel tanpa RLS: %', v_rls_bad;
  end if;

  select count(*) into v_bucket_count
  from storage.buckets
  where id in ('kadesa-documents', 'kadesa-payment-proofs');
  if v_bucket_count <> 2 then
    raise exception 'Pre-flight 0009 gagal: bucket kadesa-documents / kadesa-payment-proofs belum lengkap (% dari 2).', v_bucket_count;
  end if;

  if to_regclass('public.platform_admins') is not null then
    raise exception 'Pre-flight 0009 gagal: public.platform_admins sudah ada — migrasi 0009 kemungkinan sudah pernah jalan. Jangan jalankan dua kali.';
  end if;

  raise notice 'Pre-flight 0009 lolos: % tabel public, RLS aktif, 2 bucket ada, platform_admins belum ada.', v_table_count;
end $$;

-- ----------------------------------------------------------------------------
-- (2) platform_admins — operator platform (bukan peran workspace, G3-R08).
-- Desain gate2-backend.md §4.3; tabelnya belum pernah dibuat (V-1).
-- Server-only total: tanpa policy peran aplikasi; akses hanya service-role.
-- ----------------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null check (scope in ('billing_verify', 'billing_approve', 'price_publish', 'platform_admin')),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, scope)
);
alter table public.platform_admins enable row level security;
create index if not exists idx_platform_admins_scope
  on public.platform_admins (scope, revoked_at) where revoked_at is null;

-- ----------------------------------------------------------------------------
-- (3) rate_limit_counters — penegakan rate limit backend §1.6 (G3-R17).
-- Kunci memakai hash (bukan nilai mentah IP/email). Server-only total.
-- ----------------------------------------------------------------------------
create table if not exists public.rate_limit_counters (
  key text primary key,
  count int not null default 1 check (count >= 0),
  window_start timestamptz not null default now()
);
alter table public.rate_limit_counters enable row level security;

-- ----------------------------------------------------------------------------
-- (4) Kolom billing yang hilang (V-3 — tambahan ke tabel 0004).
-- Nilai status kanonik TETAP seperti CHECK 0004 (G3-R12): subscriptions
-- 'pending_payment'; subscription_payments.verification_status
-- 'pending'/'verified'/'rejected'.
-- ----------------------------------------------------------------------------
alter table public.subscriptions
  add column if not exists payment_method text not null default 'manual_transfer'
    check (payment_method in ('manual_transfer')),
  add column if not exists idempotency_key text unique,
  add column if not exists manual_payment_instructions_version text;

alter table public.subscription_invoices
  add column if not exists payment_window_ends_at timestamptz,
  add column if not exists void_reason text;

alter table public.subscription_payments
  add column if not exists proof_uploaded_at timestamptz,
  add column if not exists rejection_reason text
    check (rejection_reason is null or rejection_reason in
      ('amount_mismatch', 'proof_unreadable', 'no_matching_transfer', 'duplicate_payment', 'other')),
  add column if not exists bank_reference_note text
    check (bank_reference_note is null or char_length(bank_reference_note) <= 200),
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz;

-- ----------------------------------------------------------------------------
-- (5) invitations — pelacakan email + status 'declined' (G3-R07).
-- CHECK status di 0001 tidak bernama eksplisit, jadi Postgres menamainya
-- 'invitations_status_check' (pola yang sama seperti invitations_role_check
-- di 0008). DROP IF EXISTS membuatnya aman bila nama itu berbeda.
-- ----------------------------------------------------------------------------
alter table public.invitations
  add column if not exists email_status text not null default 'pending'
    check (email_status in ('pending', 'sent', 'failed')),
  add column if not exists email_sent_at timestamptz,
  add column if not exists email_attempts int not null default 0 check (email_attempts >= 0),
  add column if not exists email_error text;
alter table public.invitations drop constraint if exists invitations_status_check;
alter table public.invitations
  add constraint invitations_status_check
  check (status in ('pending', 'accepted', 'expired', 'revoked', 'declined'));
create index if not exists idx_invitations_email_status
  on public.invitations (workspace_id, email_status, email_sent_at desc);

-- ----------------------------------------------------------------------------
-- (6) profiles — FK ke auth.users + active_workspace_id (G3-R01, G3-R04).
-- (a) FK hanya ditambah bila tidak ada orphan; bila ada orphan, migrasi
--     GAGAL dengan jumlahnya (jangan tambah FK di atas data yatim).
--     Ekspektasi: 0 baris profiles (profil tidak pernah terbentuk di Gate 2).
-- ----------------------------------------------------------------------------
do $$
declare
  v_orphans int;
begin
  select count(*) into v_orphans
  from public.profiles p
  where not exists (select 1 from auth.users u where u.id = p.id);
  if v_orphans > 0 then
    raise exception 'Pre-flight profiles gagal: % baris profiles tanpa auth.users. Bersihkan dulu sebelum 0009.', v_orphans;
  end if;
end $$;
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_id_fkey'
  ) then
    alter table public.profiles
      add constraint profiles_id_fkey
      foreign key (id) references auth.users (id) on delete cascade;
  end if;
end $$;

-- (b) Workspace aktif eksplisit, server-side (G3-R04).
alter table public.profiles
  add column if not exists active_workspace_id uuid
    references public.workspaces (id) on delete set null;
create index if not exists idx_profiles_active_workspace
  on public.profiles (active_workspace_id);

-- ----------------------------------------------------------------------------
-- (7) Trigger handle_new_user (G3-R01) — profil dibuat otomatis saat
-- INSERT auth.users (semua jalur masuk: sign-up, invite, admin).
-- + backfill satu kali untuk auth.users yang sudah ada sebelum trigger.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(new.email, '@', 1), ''),
    'Pengguna'
  );
  insert into public.profiles (id, display_name)
  values (new.id, left(v_name, 120))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from anon;
drop trigger if exists trg_handle_new_user on auth.users;
create trigger trg_handle_new_user
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, display_name)
select u.id,
  left(coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(u.email, '@', 1), ''),
    'Pengguna'), 120)
from auth.users u
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- (8) Seed workspace_modules (G3-R06) — trigger + backfill.
-- Governance SENGAJA tidak dibuatkan baris: tanpa baris = terkunci.
-- ----------------------------------------------------------------------------
create or replace function public.seed_workspace_modules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.workspace_modules (workspace_id, module_key, status, settings)
  values (new.id, 'candidate', 'active', '{"seeded_by_gate3": true}'::jsonb)
  on conflict (workspace_id, module_key) do nothing;
  return new;
end;
$$;
drop trigger if exists trg_seed_workspace_modules on public.workspaces;
create trigger trg_seed_workspace_modules
  after insert on public.workspaces
  for each row execute function public.seed_workspace_modules();

insert into public.workspace_modules (workspace_id, module_key, status, settings)
select id, 'candidate', 'active', '{"seeded_by_gate3": true}'::jsonb from public.workspaces
on conflict (workspace_id, module_key) do nothing;

-- ----------------------------------------------------------------------------
-- (9) Perbaikan trigger tombstone (G3-R02).
-- Guard EXISTS: bila workspace induk sudah tidak ada (DELETE workspace
-- men-cascade ke anak), JANGAN menulis tombstone — tombstone tanpa
-- workspace induk melanggar FK sync_tombstones_workspace_id_fkey dan
-- menggagalkan seluruh DELETE. FK DIPERTAHANKAN.
-- Trigger trg_documents_sync_tombstone +
-- trg_vision_mission_items_sync_tombstone TIDAK dibuat ulang (mereka
-- memanggil fungsi ini; definisi fungsi yang diganti sudah cukup).
-- ----------------------------------------------------------------------------
create or replace function public.record_sync_tombstone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;
  end if;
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

-- ----------------------------------------------------------------------------
-- (10) Realtime publication — pemicu pull saja (ADR 0007).
-- Hanya 3 tabel tulis-offline. Guard IF NOT EXISTS via pg_publication_tables.
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'events') then
    alter publication supabase_realtime add table public.events;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'programs') then
    alter publication supabase_realtime add table public.programs;
  end if;
end $$;


-- ----------------------------------------------------------------------------
-- (12) AMENDEMEN PERBAIKAN KEAMANAN Gate 3 (temuan audit S-01..S-16).
-- Semua objek di sini BARU di 0009 (belum pernah dieksekusi di live) atau
-- menggantikan definisi 0001/0002/0005 dengan versi yang lebih ketat.
-- TIDAK mengubah migrasi 0001-0008 (file-file itu tidak disentuh).
-- ----------------------------------------------------------------------------

-- (12a) S-12: platform_audit_logs - jejak peristiwa tanpa workspace
-- (login_failed, mfa_enabled/disabled, price_published, pemberian scope).
-- workspace_id NULLABLE tanpa FK wajib; server-only total (tanpa policy
-- peran aplikasi; tulis hanya service-role lewat writePlatformAuditLog).
create table if not exists public.platform_audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete set null,
  actor_user_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.platform_audit_logs enable row level security;
create index if not exists idx_platform_audit_logs_action
  on public.platform_audit_logs (action, created_at desc);
create index if not exists idx_platform_audit_logs_actor
  on public.platform_audit_logs (actor_user_id, created_at desc);

-- (12b) S-07: stempel waktu penerbitan URL upload bukti bayar - complete()
-- menegakkan jendela 15 menit dari stempel ini (bukan klaim expiresAt semata).
alter table public.subscription_payments
  add column if not exists proof_upload_requested_at timestamptz;

-- (12c) S-15: platform_admins.granted_by ber-FK ke auth.users (hanya bila
-- tidak ada orphan; tabel masih kosong saat 0009 pertama jalan).
do $$
begin
  if not exists (
    select 1 from public.platform_admins p
    where p.granted_by is not null
      and not exists (select 1 from auth.users u where u.id = p.granted_by)
  ) and not exists (
    select 1 from pg_constraint where conname = 'platform_admins_granted_by_fkey'
  ) then
    alter table public.platform_admins
      add constraint platform_admins_granted_by_fkey
      foreign key (granted_by) references auth.users (id) on delete set null;
  end if;
end $$;

-- (12d) S-15: seed_workspace_modules tidak di-REVOKE sebelumnya - tutup.
revoke execute on function public.seed_workspace_modules() from anon;

-- (12e) S-03: accept_invitation diperketat (menggantikan definisi 0001).
-- (i) EXECUTE dicabut dari authenticated: fungsi hanya boleh dipanggil
-- service-role (Server Action acceptInvitation). Pemeriksaan
-- p_user_id = auth.uid() TIDAK bisa dipakai di sini karena pemanggil sah
-- (admin client) berjalan tanpa JWT pengguna - sebagai gantinya RPC
-- memverifikasi email pengguna p_user_id sama dengan email undangan.
-- (ii) Undangan TIDAK lagi mengaktifkan kembali anggota suspended dan
-- TIDAK menimpa peran anggota aktif: keduanya ditolak dengan pesan yang
-- mengarahkan ke reactivateMember / updateMemberRole.
create or replace function public.accept_invitation(p_token_hash text, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invitations%rowtype;
  v_membership_id uuid;
  v_user_email text;
  v_existing_status text;
begin
  if p_token_hash is null or p_token_hash = '' then
    raise exception 'Token undangan tidak valid.';
  end if;
  if p_user_id is null then
    raise exception 'Pengguna tidak valid.';
  end if;
  select * into v_inv from public.invitations
    where token_hash = p_token_hash for update;
  if not found then
    raise exception 'Undangan tidak ditemukan.';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Undangan sudah tidak berlaku.';
  end if;
  if v_inv.expires_at <= now() then
    update public.invitations set status = 'expired' where id = v_inv.id;
    raise exception 'Undangan sudah kedaluwarsa.';
  end if;
  select lower(email) into v_user_email from auth.users where id = p_user_id;
  if v_user_email is null or v_user_email <> lower(v_inv.email) then
    raise exception 'Undangan ini bukan untuk pengguna tersebut.';
  end if;
  select m.status into v_existing_status
  from public.memberships m
  where m.workspace_id = v_inv.workspace_id and m.user_id = p_user_id;
  if v_existing_status = 'suspended' then
    raise exception 'Anggota sedang suspended - gunakan reaktivasi anggota, bukan undangan baru.';
  end if;
  if v_existing_status = 'active' then
    raise exception 'Email sudah menjadi anggota aktif workspace ini.';
  end if;
  insert into public.memberships (workspace_id, user_id, role, status)
    values (v_inv.workspace_id, p_user_id, v_inv.role, 'active')
    on conflict (workspace_id, user_id) do nothing
    returning id into v_membership_id;
  if v_membership_id is null then
    raise exception 'Keanggotaan sudah ada (konflik bersamaan).';
  end if;
  update public.invitations
    set status = 'accepted', accepted_at = now()
    where id = v_inv.id;
  return v_membership_id;
end;
$$;
revoke execute on function public.accept_invitation(text, uuid) from anon;
revoke execute on function public.accept_invitation(text, uuid) from authenticated;

-- (12f) S-06: RPC transaksional alih kepemilikan workspace.
-- Satu transaksi: kunci kedua baris membership (FOR UPDATE), promosikan
-- target ke owner, hapus baris Owner lama, insert-ulang sebagai admin,
-- tulis audit. Pemanggil diverifikasi lewat tabel memberships (bukan
-- auth.uid(), karena dipanggil service-role dari Server Action).
-- AAL2 dicek di Server Action sebelum RPC (bukan di sini).
create or replace function public.transfer_workspace_ownership(
  p_workspace_id uuid, p_caller_user_id uuid, p_new_owner_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_role text;
  v_target_role text;
  v_target_status text;
begin
  if p_workspace_id is null or p_caller_user_id is null or p_new_owner_user_id is null then
    raise exception 'Parameter tidak lengkap.';
  end if;
  if p_caller_user_id = p_new_owner_user_id then
    raise exception 'Pemilik baru harus anggota lain.';
  end if;
  select role into v_caller_role from public.memberships
    where workspace_id = p_workspace_id and user_id = p_caller_user_id for update;
  if not found or v_caller_role <> 'owner' then
    raise exception 'Pemanggil bukan Owner workspace.';
  end if;
  select role, status into v_target_role, v_target_status from public.memberships
    where workspace_id = p_workspace_id and user_id = p_new_owner_user_id for update;
  if not found then
    raise exception 'Calon pemilik tidak ditemukan.';
  end if;
  if v_target_status <> 'active' then
    raise exception 'Calon pemilik tidak aktif.';
  end if;
  if v_target_role = 'owner' then
    raise exception 'Calon pemilik sudah Owner.';
  end if;
  update public.memberships set role = 'owner'
    where workspace_id = p_workspace_id and user_id = p_new_owner_user_id;
  delete from public.memberships
    where workspace_id = p_workspace_id and user_id = p_caller_user_id;
  insert into public.memberships (workspace_id, user_id, role, status)
    values (p_workspace_id, p_caller_user_id, 'admin', 'active');
  insert into public.audit_logs (workspace_id, actor_user_id, action, entity_type, entity_id, metadata)
    values (p_workspace_id, p_caller_user_id, 'ownership_transferred', 'workspace', p_workspace_id,
      jsonb_build_object('new_owner_user_id', p_new_owner_user_id));
  return true;
end;
$$;
revoke execute on function public.transfer_workspace_ownership(uuid, uuid, uuid) from anon;
revoke execute on function public.transfer_workspace_ownership(uuid, uuid, uuid) from authenticated;

-- (12g) S-02: RLS setingkat baris untuk tugas/agenda/riwayat (menggantikan
-- policy 0002 yang hanya setingkat workspace). Peran non-Member tidak
-- berubah (anggota aktif melihat semua). Auditor tetap melihat semua
-- (peran auditor <> 'member'). Member hanya baris miliknya:
-- tugas: assignee atau pembuat; agenda: pemilik atau peserta
-- (participants jsonb berisi array string uuid); riwayat: tugas miliknya.
-- Server Action tetap menjadi lapis pertama; policy ini lapis kedua yang
-- menutup akses PostgREST/Realtime langsung.
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks
  for select using (
    public.is_active_member(workspace_id)
    and (public.member_role(workspace_id) <> 'member'
      or assignee_user_id = auth.uid()
      or created_by = auth.uid())
  );
drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select using (
    public.is_active_member(workspace_id)
    and (public.member_role(workspace_id) <> 'member'
      or owner_user_id = auth.uid()
      or participants @> jsonb_build_array(auth.uid()::text))
  );
drop policy if exists task_status_history_select on public.task_status_history;
create policy task_status_history_select on public.task_status_history
  for select using (
    public.is_active_member(workspace_id)
    and (public.member_role(workspace_id) <> 'member'
      or exists (select 1 from public.tasks t
        where t.id = task_status_history.task_id
          and (t.assignee_user_id = auth.uid() or t.created_by = auth.uid())))
  );

-- (12h) S-02: trigger guard publish - transisi KE published pada profil
-- calon / visi-misi hanya Owner/Admin bila dipanggil dengan JWT peran
-- aplikasi. auth.uid() null (service-role dari Server Action) dilewati:
-- jalur server tetap dijaga requireMembership('publish') + entitlement.
-- Edit menuju draft oleh Editor TIDAK diblokir (hanya arah publish).
create or replace function public.guard_publish_transition()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_table_name = 'candidate_profiles' then
    if old.publication_status is distinct from new.publication_status
      and new.publication_status = 'published'
      and public.member_role(new.workspace_id) not in ('owner', 'admin') then
      raise exception 'Publish profil hanya boleh dilakukan Owner/Admin.';
    end if;
  elsif tg_table_name = 'vision_mission_items' then
    if old.status is distinct from new.status
      and new.status = 'published'
      and public.member_role(new.workspace_id) not in ('owner', 'admin') then
      raise exception 'Publish visi-misi hanya boleh dilakukan Owner/Admin.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_publish_candidate_profiles on public.candidate_profiles;
create trigger trg_guard_publish_candidate_profiles
  before update on public.candidate_profiles
  for each row execute function public.guard_publish_transition();
drop trigger if exists trg_guard_publish_vision_mission on public.vision_mission_items;
create trigger trg_guard_publish_vision_mission
  before update on public.vision_mission_items
  for each row execute function public.guard_publish_transition();

-- (12i) S-02: policy Storage dokumen selaras dengan documents.visibility.
-- Baca objek hanya bila ada baris metadata yang cocok dengan path
-- (storage_path = name) DAN visibility mengizinkan: team untuk anggota
-- aktif, private hanya uploader atau Owner/Admin. Objek yatim (tanpa
-- metadata) tidak bisa dibaca langsung. Signed URL via admin tetap
-- menjadi jalur unduh aplikasi (getDocumentDownloadUrl).
drop policy if exists "kadesa_documents_select" on storage.objects;
create policy "kadesa_documents_select" on storage.objects
  for select using (
    bucket_id = 'kadesa-documents'
    and public.is_active_member((split_part(name, '/', 1))::uuid)
    and exists (select 1 from public.documents d
      where d.storage_path = storage.objects.name
        and d.workspace_id = (split_part(name, '/', 1))::uuid
        and (d.visibility = 'team'
          or d.uploaded_by = auth.uid()
          or public.member_role(d.workspace_id) in ('owner', 'admin')))
  );

-- ----------------------------------------------------------------------------
-- (11) Penegasan akhir 0009 — gagal bila ada objek yang hilang.
-- ----------------------------------------------------------------------------
do $$
declare
  v_missing text[] := '{}';
  v_src text;
  v_no_module int;
begin
  if to_regclass('public.platform_admins') is null then
    v_missing := array_append(v_missing, 'platform_admins');
  end if;
  if to_regclass('public.rate_limit_counters') is null then
    v_missing := array_append(v_missing, 'rate_limit_counters');
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'subscriptions'
                   and column_name = 'idempotency_key') then
    v_missing := array_append(v_missing, 'subscriptions.idempotency_key');
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'subscription_invoices'
                   and column_name = 'payment_window_ends_at') then
    v_missing := array_append(v_missing, 'subscription_invoices.payment_window_ends_at');
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'subscription_payments'
                   and column_name = 'approved_by') then
    v_missing := array_append(v_missing, 'subscription_payments.approved_by');
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'invitations'
                   and column_name = 'email_status') then
    v_missing := array_append(v_missing, 'invitations.email_status');
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles'
                   and column_name = 'active_workspace_id') then
    v_missing := array_append(v_missing, 'profiles.active_workspace_id');
  end if;
  if not exists (select 1 from pg_trigger
                 where tgname = 'trg_handle_new_user') then
    v_missing := array_append(v_missing, 'trg_handle_new_user');
  end if;
  if not exists (select 1 from pg_trigger
                 where tgname = 'trg_seed_workspace_modules') then
    v_missing := array_append(v_missing, 'trg_seed_workspace_modules');
  end if;
  if to_regclass('public.platform_audit_logs') is null then
    v_missing := array_append(v_missing, 'platform_audit_logs');
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'subscription_payments'
                   and column_name = 'proof_upload_requested_at') then
    v_missing := array_append(v_missing, 'subscription_payments.proof_upload_requested_at');
  end if;
  if not exists (select 1 from pg_proc
                 where proname = 'transfer_workspace_ownership'
                   and pg_function_is_visible(oid)) then
    v_missing := array_append(v_missing, 'transfer_workspace_ownership');
  end if;
  select prosrc into v_src from pg_proc
  where proname = 'accept_invitation'
    and pg_function_is_visible(oid);
  if v_src is null or position('suspended' in v_src) = 0 then
    v_missing := array_append(v_missing, 'accept_invitation guard suspended');
  end if;
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'tasks'
                   and policyname = 'tasks_select') then
    v_missing := array_append(v_missing, 'tasks_select');
  end if;
  select prosrc into v_src from pg_proc
  where proname = 'record_sync_tombstone'
    and pg_function_is_visible(oid);
  if v_src is null or position('exists (select 1 from public.workspaces' in v_src) = 0 then
    v_missing := array_append(v_missing, 'record_sync_tombstone guard EXISTS');
  end if;
  select count(*) into v_no_module
  from public.workspaces w
  where not exists (select 1 from public.workspace_modules m
                    where m.workspace_id = w.id
                      and m.module_key = 'candidate'
                      and m.status = 'active');
  if v_no_module > 0 then
    v_missing := array_append(v_missing, format('%s workspace tanpa modul candidate/active', v_no_module));
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'Pemeriksaan 0009 gagal — hilang: %', array_to_string(v_missing, ', ');
  end if;
  raise notice 'Pemeriksaan 0009 lolos: platform_admins + rate_limit_counters ber-RLS, kolom billing/invitations/profiles ada, trigger handle_new_user + seed_workspace_modules ada, guard tombstone ada, semua workspace punya modul candidate/active.';
end $$;

-- ============================================================================
-- Akhir 0009. Tabel baru: platform_admins, rate_limit_counters,
-- platform_audit_logs (total 35).
-- Lanjut: eksekusi di SQL Editor proyek "nobi Project", lalu PR backend B2.
-- ============================================================================
