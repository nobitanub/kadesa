-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0001: Platform & identitas
-- ============================================================================
-- Urutan   : 0001 dari 0006 (jalankan berurutan, lihat README.md).
-- Sumber   : Gate 1 §3 (data model final), DATA_MODEL.md §2-§3,
--            API_CONTRACT.md §3 (matriks peran), SECURITY_PRIVACY.md,
--            ADR 0003 (amandemen G1-R18: offline-first, Supabase sumber
--            kebenaran) dan ADR 0004 (RLS defense-in-depth).
-- Prasyarat: proyek Supabase "nobi Project" (ref bfwtjoznirrnkkpzunzo),
--            region Tokyo. JANGAN buat proyek baru. Jalankan sebagai pemilik
--            proyek di Dashboard > SQL Editor. TIDAK ada secret/key di file
--            ini. Service-role key TIDAK PERNAH dipakai di migrasi ini.
-- Catatan  : RLS + policy disertakan dalam migrasi yang sama dengan tabel
--            (ADR 0004). Penulisan audit & riwayat status yang bertanda
--            "server-only" TIDAK punya policy INSERT untuk peran aplikasi:
--            ditulis lewat Server Action memakai service-role key di sisi
--            server (bukan browser).
-- ============================================================================

-- Ekstensi untuk gen_random_uuid() (sudah tersedia di Supabase; aman diulang).
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Fungsi pembantu (SECURITY DEFINER, hanya membaca memberships).
-- Dipakai policy RLS di semua migrasi. search_path dikunci ke public.
-- Ditulis plpgsql (bukan language sql): PostgreSQL memvalidasi isi
-- fungsi SQL saat dibuat, dan tabel memberships baru ada belakangan di
-- file ini — versi SQL gagal 42P01 saat eksekusi 2026-12-08. plpgsql
-- baru memeriksa rujukan tabel saat fungsi dipanggil.
-- ----------------------------------------------------------------------------

-- updated_at otomatis.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- true bila pengguna saat ini anggota AKTIF workspace tersebut.
create or replace function public.is_active_member(p_workspace_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
end;
$$;

-- Peran pengguna saat ini di workspace (null bila bukan anggota aktif).
create or replace function public.member_role(p_workspace_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return (
    select m.role from public.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
      and m.status = 'active'
    limit 1
  );
end;
$$;

-- true bila pengguna saat ini Owner workspace tersebut.
create or replace function public.is_workspace_owner(p_workspace_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
      and m.status = 'active'
  );
end;
$$;

-- true bila pengguna boleh melihat data billing workspace (Owner, atau
-- anggota aktif yang diberi capability billing eksplisit, G1-R05 / T-3).
create or replace function public.has_billing_access(p_workspace_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.memberships m
    where m.workspace_id = p_workspace_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and (m.role = 'owner' or m.billing_access = true)
  );
end;
$$;

revoke execute on function public.is_active_member(uuid) from anon;
revoke execute on function public.member_role(uuid) from anon;
revoke execute on function public.is_workspace_owner(uuid) from anon;
revoke execute on function public.has_billing_access(uuid) from anon;

-- ----------------------------------------------------------------------------
-- modules — katalog modul platform (candidate aktif, governance dormant).
-- Baca publik; tulis hanya server (tidak ada policy tulis untuk peran aplikasi).
-- ----------------------------------------------------------------------------
create table if not exists public.modules (
  key text primary key,
  name text not null,
  description text not null default '',
  availability text not null default 'planned'
    check (availability in ('planned', 'available')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_modules_updated_at
  before update on public.modules
  for each row execute function public.set_updated_at();

alter table public.modules enable row level security;
-- Baca katalog boleh untuk semua (termasuk anon, untuk halaman harga).
create policy modules_select_all on public.modules
  for select using (true);

-- Katalog awal (idempoten). Governance tetap 'planned' = dormant di MVP.
insert into public.modules (key, name, description, availability) values
  ('candidate', 'Modul Calon', 'Workspace pribadi calon kepala desa dan tim inti.', 'available'),
  ('governance', 'Modul Kepala Desa', 'Workspace kepemimpinan pasca-aktivasi; dormant di MVP, opt-in eksplisit.', 'planned')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- workspaces — satu workspace = satu pelanggan (individu) + tim intinya.
-- G1-R07: notification_prefs jsonb (allowlist, divalidasi aplikasi).
-- G1-R18: synced_at/sync_status mendukung offline-first (kolom sinkron).
-- ----------------------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) >= 3 and char_length(name) <= 120),
  slug text not null unique,
  village_name text not null,
  district_name text,
  regency_name text,
  province_name text,
  timezone text not null default 'Asia/Jakarta',
  notification_prefs jsonb not null default '{}'::jsonb,
  is_seed boolean not null default false,
  sync_status text not null default 'synced'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_workspaces_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();
create index if not exists idx_workspaces_created_by on public.workspaces (created_by);

alter table public.workspaces enable row level security;
-- Baca: anggota aktif, atau pembuat workspace (sebelum membership dibuat).
create policy workspaces_select on public.workspaces
  for select using (
    public.is_active_member(id) or created_by = auth.uid()
  );
-- Buat: pengguna login; created_by harus dirinya sendiri (server yang isi).
create policy workspaces_insert on public.workspaces
  for insert with check (created_by = auth.uid());
-- Ubah: hanya Owner. Tidak ada policy DELETE: workspace tidak pernah dihapus
-- sebagai efek samping (G1-R09); penghapusan = workflow tata kelola terpisah.
create policy workspaces_update on public.workspaces
  for update using (public.is_workspace_owner(id))
  with check (public.is_workspace_owner(id));

-- ----------------------------------------------------------------------------
-- memberships — keanggotaan + peran. Peran produksi (G1-R05):
-- owner / admin / editor / coordinator / member / auditor.
-- ----------------------------------------------------------------------------
create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('owner', 'admin', 'editor', 'coordinator', 'member', 'auditor')),
  status text not null default 'invited'
    check (status in ('invited', 'active', 'suspended')),
  -- Capability billing eksplisit (T-3). Default false; Owner selalu boleh
  -- lewat has_billing_access() tanpa bergantung kolom ini.
  billing_access boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);
create index if not exists idx_memberships_user_status on public.memberships (user_id, status);
create index if not exists idx_memberships_workspace on public.memberships (workspace_id, status);
create trigger trg_memberships_updated_at
  before update on public.memberships
  for each row execute function public.set_updated_at();

-- Owner tidak boleh diturunkan perannya / dinonaktifkan lewat UPDATE biasa.
-- Alih kepemilikan hanya lewat transferWorkspaceOwnership (Server Action +
-- audit), bukan UPDATE langsung.
create or replace function public.protect_workspace_owner()
returns trigger
language plpgsql
as $$
begin
  if old.role = 'owner' and (new.role <> 'owner' or new.status <> 'active') then
    raise exception 'Owner workspace tidak dapat diturunkan perannya atau dinonaktifkan lewat jalur ini.';
  end if;
  return new;
end;
$$;
create trigger trg_memberships_protect_owner
  before update on public.memberships
  for each row execute function public.protect_workspace_owner();

alter table public.memberships enable row level security;
create policy memberships_select on public.memberships
  for select using (public.is_active_member(workspace_id));
-- Tambah anggota: Owner/Admin. Pengecualian ayam-telur: pembuat workspace
-- boleh membuat membership Owner untuk dirinya sendiri saat workspace dibuat.
create policy memberships_insert on public.memberships
  for insert with check (
    public.member_role(workspace_id) in ('owner', 'admin')
    or (
      role = 'owner' and user_id = auth.uid()
      and exists (select 1 from public.workspaces w
                  where w.id = workspace_id and w.created_by = auth.uid())
    )
  );
create policy memberships_update on public.memberships
  for update using (public.member_role(workspace_id) in ('owner', 'admin'))
  with check (public.member_role(workspace_id) in ('owner', 'admin'));
-- Tidak ada policy DELETE: tidak ada deleteMember (API_CONTRACT §4).

-- ----------------------------------------------------------------------------
-- profiles — profil pengguna (id = auth.users.id).
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key,
  display_name text not null check (char_length(display_name) >= 1 and char_length(display_name) <= 120),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
-- Baca: diri sendiri, atau anggota workspace yang sama dengan pemilik profil.
create policy profiles_select on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1 from public.memberships m1
      join public.memberships m2 on m2.workspace_id = m1.workspace_id
      where m1.user_id = auth.uid() and m1.status = 'active'
        and m2.user_id = public.profiles.id and m2.status = 'active'
    )
  );
create policy profiles_insert on public.profiles
  for insert with check (id = auth.uid());
create policy profiles_update on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- ----------------------------------------------------------------------------
-- invitations — undangan anggota (token mentah TIDAK PERNAH disimpan).
-- T-1: status pending/accepted/expired/revoked + revoked_at.
-- T-9: kolom token_hash dilarang di-SELECT peran aplikasi (REVOKE di 0005,
-- setelah semua tabel ada; dicatat di sini supaya tidak lupa).
-- ----------------------------------------------------------------------------
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null check (role in ('admin', 'editor', 'coordinator', 'member', 'auditor')),
  token_hash text not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_invitations_workspace on public.invitations (workspace_id, status);
create index if not exists idx_invitations_token on public.invitations (token_hash);
create trigger trg_invitations_updated_at
  before update on public.invitations
  for each row execute function public.set_updated_at();

alter table public.invitations enable row level security;
-- Baca/undang/cabut: hanya Owner/Admin. Peran Owner dan Admin TIDAK boleh
-- diundang lewat jalur ini (dicek CHECK role + validasi Server Action;
-- Admin hanya dibuat Owner lewat perubahan membership langsung, A5 C-4).
create policy invitations_select on public.invitations
  for select using (public.member_role(workspace_id) in ('owner', 'admin'));
create policy invitations_insert on public.invitations
  for insert with check (
    public.member_role(workspace_id) in ('owner', 'admin')
    and invited_by = auth.uid()
  );
create policy invitations_update on public.invitations
  for update using (public.member_role(workspace_id) in ('owner', 'admin'))
  with check (public.member_role(workspace_id) in ('owner', 'admin'));

-- Terima undangan: fungsi SECURITY DEFINER (server-side). Menerima hash
-- token (sha256 heksadesimal dari token mentah), memvalidasi status +
-- kedaluwarsa, lalu membuat membership aktif dan menandai undangan accepted.
-- Token mentah tidak pernah masuk database; fungsi ini satu-satunya jalur
-- yang membaca token_hash untuk pencocokan.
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
-- Hanya Server Action (service-role / pemanggil terautentikasi) yang boleh
-- memanggil; validasi p_user_id = auth.uid() dilakukan di Server Action.

-- ----------------------------------------------------------------------------
-- workspace_modules — entitlement modul per workspace (registry modul).
-- ----------------------------------------------------------------------------
create table if not exists public.workspace_modules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  module_key text not null references public.modules (key),
  status text not null default 'available'
    check (status in ('available', 'active', 'suspended', 'archived')),
  activated_by uuid,
  activated_at timestamptz,
  suspended_by uuid,
  suspended_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, module_key)
);
create trigger trg_workspace_modules_updated_at
  before update on public.workspace_modules
  for each row execute function public.set_updated_at();

alter table public.workspace_modules enable row level security;
create policy workspace_modules_select on public.workspace_modules
  for select using (public.is_active_member(workspace_id));
-- Ubah status modul: hanya Owner (aktivasi dicatat di module_audit_events).
create policy workspace_modules_insert on public.workspace_modules
  for insert with check (public.is_workspace_owner(workspace_id));
create policy workspace_modules_update on public.workspace_modules
  for update using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

-- ----------------------------------------------------------------------------
-- module_audit_events — jejak aktivasi/penonaktifan modul.
-- Append-only, tulis server-only (tidak ada policy INSERT/UPDATE/DELETE
-- untuk peran aplikasi; Server Action memakai service-role di sisi server).
-- ----------------------------------------------------------------------------
create table if not exists public.module_audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  module_key text not null,
  actor_user_id uuid not null,
  event_type text not null
    check (event_type in ('activation', 'deactivation', 'suspension', 'reactivation', 'role_assignment', 'data_copy')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_module_audit_events_ws on public.module_audit_events (workspace_id, created_at desc);

alter table public.module_audit_events enable row level security;
create policy module_audit_events_select on public.module_audit_events
  for select using (public.is_active_member(workspace_id));

-- Trigger anti-ubah untuk tabel append-only (lapis kedua setelah RLS).
create or replace function public.forbid_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Tabel audit bersifat append-only dan tidak boleh diubah atau dihapus.';
end;
$$;
create trigger trg_module_audit_events_immutable
  before update or delete on public.module_audit_events
  for each row execute function public.forbid_audit_mutation();

-- ============================================================================
-- Akhir 0001. Tabel: modules, workspaces, profiles, memberships,
-- invitations, workspace_modules, module_audit_events (7 tabel).
-- Lanjut: 0002_modul_calon.sql
-- ============================================================================
