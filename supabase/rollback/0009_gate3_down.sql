-- ============================================================================
-- Kadesa — Gate 3 — Rollback 0009 (HANYA dev/staging, sebelum ada data nyata)
-- ============================================================================
-- Urutan: jalankan file ini SATU kali di SQL Editor. Urutan di dalam file
-- sudah terbalik terhadap 0009 (dependensi dibalik).
-- PERINGATAN: rollback menghapus tabel platform_admins + rate_limit_counters
-- + platform_audit_logs beserta isinya, menghapus kolom billing/invitations/
-- profiles, trigger handle_new_user + seed_workspace_modules, fungsi
-- transfer_workspace_ownership + guard publish, dan mengembalikan fungsi
-- record_sync_tombstone ke versi 0007 (tanpa guard EXISTS) serta policy
-- tasks/events/history + Storage dokumen + accept_invitation ke versi
-- 0001/0002/0005. Baris workspace_modules yang dibuat trigger/backfill
-- 0009 ikut terhapus (hanya baris berpenanda settings.seeded_by_gate3;
-- baris lama tanpa penanda TIDAK disentuh - perbaikan S-15).
-- Jangan jalankan di produksi bila sudah ada data nyata.
-- ============================================================================


-- (12) Kembalikan policy RLS + Storage + RPC undangan ke versi 0001/0002/0005
-- dan hapus objek amendemen keamanan Gate 3 (S-02/S-03/S-06/S-12).
drop trigger if exists trg_guard_publish_candidate_profiles on public.candidate_profiles;
drop trigger if exists trg_guard_publish_vision_mission on public.vision_mission_items;
drop function if exists public.guard_publish_transition();

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks
  for select using (public.is_active_member(workspace_id));
drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select using (public.is_active_member(workspace_id));
drop policy if exists task_status_history_select on public.task_status_history;
create policy task_status_history_select on public.task_status_history
  for select using (public.is_active_member(workspace_id));

drop policy if exists "kadesa_documents_select" on storage.objects;
create policy "kadesa_documents_select" on storage.objects
  for select using (
    bucket_id = 'kadesa-documents'
    and public.is_active_member((split_part(name, '/', 1))::uuid)
  );

drop function if exists public.transfer_workspace_ownership(uuid, uuid, uuid);

-- Kembalikan accept_invitation ke versi 0001 (tanpa guard suspended/email,
-- EXECUTE kembali untuk authenticated seperti semula).
create or replace function public.accept_invitation(p_token_hash text, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invitations%rowtype;
  v_membership_id uuid;
begin
  if p_token_hash is null or p_token_hash = '' then
    raise exception 'Token undangan tidak valid.';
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
  insert into public.memberships (workspace_id, user_id, role, status)
    values (v_inv.workspace_id, p_user_id, v_inv.role, 'active')
    on conflict (workspace_id, user_id)
    do update set role = excluded.role, status = 'active'
    returning id into v_membership_id;
  update public.invitations
    set status = 'accepted', accepted_at = now()
    where id = v_inv.id;
  return v_membership_id;
end;
$$;
revoke execute on function public.accept_invitation(text, uuid) from anon;
grant execute on function public.accept_invitation(text, uuid) to authenticated;

-- Hapus tabel audit platform + kolom stempel upload bukti.
drop table if exists public.platform_audit_logs;
alter table public.subscription_payments drop column if exists proof_upload_requested_at;

-- (10) Realtime: keluarkan 3 tabel dari publication.
do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and tablename = 'tasks') then
    alter publication supabase_realtime drop table public.tasks;
  end if;
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and tablename = 'events') then
    alter publication supabase_realtime drop table public.events;
  end if;
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and tablename = 'programs') then
    alter publication supabase_realtime drop table public.programs;
  end if;
end $$;

-- (9) Kembalikan record_sync_tombstone ke versi 0007 (tanpa guard EXISTS).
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

-- (8) Hapus trigger seed + baris workspace_modules yang dibuat 0009.
drop trigger if exists trg_seed_workspace_modules on public.workspaces;
drop function if exists public.seed_workspace_modules();
-- S-15: hanya baris berpenanda settings.seeded_by_gate3 yang dihapus -
-- kriteria lama (candidate/active tanpa activated_by) bisa menghapus baris
-- lama yang kebetulan memenuhi kriteria yang sama.
delete from public.workspace_modules
where module_key = 'candidate' and status = 'active'
  and settings ->> 'seeded_by_gate3' = 'true';

-- (7) Hapus trigger handle_new_user + fungsinya.
-- Baris profiles yang dibuat trigger/backfill DIBIARKAN (data pengguna);
-- FK profiles_id_fkey dihapus di langkah (6).
drop trigger if exists trg_handle_new_user on auth.users;
drop function if exists public.handle_new_user();

-- (6) profiles: hapus FK + kolom active_workspace_id.
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles drop column if exists active_workspace_id;

-- (5) invitations: hapus kolom email + kembalikan status CHECK ke 4 nilai 0001.
alter table public.invitations drop column if exists email_status;
alter table public.invitations drop column if exists email_sent_at;
alter table public.invitations drop column if exists email_attempts;
alter table public.invitations drop column if exists email_error;
drop index if exists public.idx_invitations_email_status;
alter table public.invitations drop constraint if exists invitations_status_check;
alter table public.invitations
  add constraint invitations_status_check
  check (status in ('pending', 'accepted', 'expired', 'revoked'));

-- (4) Kolom billing yang hilang.
alter table public.subscriptions drop column if exists payment_method;
alter table public.subscriptions drop column if exists idempotency_key;
alter table public.subscriptions drop column if exists manual_payment_instructions_version;
alter table public.subscription_invoices drop column if exists payment_window_ends_at;
alter table public.subscription_invoices drop column if exists void_reason;
alter table public.subscription_payments drop column if exists proof_uploaded_at;
alter table public.subscription_payments drop column if exists rejection_reason;
alter table public.subscription_payments drop column if exists bank_reference_note;
alter table public.subscription_payments drop column if exists approved_by;
alter table public.subscription_payments drop column if exists approved_at;

-- (3) + (2) Hapus tabel baru 0009.
drop table if exists public.rate_limit_counters;
drop table if exists public.platform_admins;

do $$
begin
  raise notice 'Rollback 0009 selesai: platform_admins + rate_limit_counters + platform_audit_logs dihapus, kolom/trigger/RPC 0009 dihapus, policy + accept_invitation kembali ke 0001/0002/0005, record_sync_tombstone kembali ke versi 0007.';
end $$;
