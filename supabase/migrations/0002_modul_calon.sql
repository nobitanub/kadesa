-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0002: Modul Calon (domain)
-- ============================================================================
-- Urutan   : 0002 dari 0006. Prasyarat: 0001_platform.sql sudah jalan.
-- Sumber   : Gate 1 §3.2 delta T-2–T-8, K-1, K-2; G1-R03 (photo_path nullable,
--            tanpa UI upload di MVP), G1-R06 (events.program_id nullable),
--            G1-R08 (documents.visibility='public' DITAHAN sampai S20),
--            G1-R12 (larangan hard delete tugas/agenda/program),
--            G1-R15 (kolom is_seed ada; baris seed TIDAK di produksi),
--            G1-R18 (kolom sinkron offline-first di tabel domain),
--            DATA_MODEL.md §3.
-- Catatan  : RLS + policy disertakan dalam migrasi yang sama (ADR 0004).
--            task_status_history ditulis otomatis oleh trigger dari perubahan
--            status tasks (sumber kebenaran "tepat waktu", Gate 1 §1.4 butir 2).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- candidate_profiles — satu profil per workspace.
-- T-3: published_at nullable. T-5: slug_is_manual. G1-R03: photo_path
-- nullable, tanpa UI upload di MVP (avatar tetap inisial).
-- Riwayat singkat = paragraf ke-2 biography (T-4, tanpa kolom baru).
-- ----------------------------------------------------------------------------
create table if not exists public.candidate_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces (id) on delete cascade,
  public_name text not null check (char_length(public_name) >= 3 and char_length(public_name) <= 80),
  biography text not null default '' check (char_length(biography) <= 5000),
  photo_path text,
  public_email text check (public_email is null or char_length(public_email) <= 100),
  public_phone text,
  public_slug text not null unique,
  slug_is_manual boolean not null default false,
  publication_status text not null default 'draft' check (publication_status in ('draft', 'published')),
  published_at timestamptz,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_candidate_profiles_updated_at
  before update on public.candidate_profiles
  for each row execute function public.set_updated_at();

alter table public.candidate_profiles enable row level security;
-- Baca: anggota aktif. Publikasi publik DITAHAN sampai S20 diputuskan
-- (G1-R08): belum ada policy baca anon untuk profil published.
create policy candidate_profiles_select on public.candidate_profiles
  for select using (public.is_active_member(workspace_id));
-- Tulis: Owner/Admin/Editor (capability "Edit public profile", T-1:
-- publish adalah capability terpisah yang dicek Server Action).
create policy candidate_profiles_insert on public.candidate_profiles
  for insert with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor'));
create policy candidate_profiles_update on public.candidate_profiles
  for update using (public.member_role(workspace_id) in ('owner', 'admin', 'editor'))
  with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor'));

-- ----------------------------------------------------------------------------
-- vision_mission_items — visi (tepat 1 per workspace) + misi bernomor.
-- T-2: partial unique index visi. T-3: published_at nullable.
-- ----------------------------------------------------------------------------
create table if not exists public.vision_mission_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('vision', 'mission')),
  title text not null check (char_length(title) >= 1 and char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 5000),
  sort_order int not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_vision_mission_items_updated_at
  before update on public.vision_mission_items
  for each row execute function public.set_updated_at();
-- T-2: tepat satu visi per workspace. Aturan aplikasi: title='Visi' untuk
-- baris visi; misi tidak dibatasi jumlahnya.
create unique index if not exists uq_vision_one_per_workspace
  on public.vision_mission_items (workspace_id) where kind = 'vision';
create index if not exists idx_vision_mission_ws_kind
  on public.vision_mission_items (workspace_id, kind, sort_order);

alter table public.vision_mission_items enable row level security;
create policy vision_mission_items_select on public.vision_mission_items
  for select using (public.is_active_member(workspace_id));
create policy vision_mission_items_insert on public.vision_mission_items
  for insert with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor'));
create policy vision_mission_items_update on public.vision_mission_items
  for update using (public.member_role(workspace_id) in ('owner', 'admin', 'editor'))
  with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor'));
-- Hapus misi: guard "minimal 1 misi" ditegakkan Server Action
-- (deleteVisionMissionItem). Hard delete diizinkan di sini (G1-R12).
create policy vision_mission_items_delete on public.vision_mission_items
  for delete using (public.member_role(workspace_id) in ('owner', 'admin', 'editor'));

-- ----------------------------------------------------------------------------
-- programs — 8 kategori kanonik (T-6). K-1 is_seed, K-2 deleted_at.
-- ----------------------------------------------------------------------------
create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) >= 3 and char_length(title) <= 120),
  description text not null default '' check (char_length(description) <= 5000),
  category text not null check (category in (
    'Infrastruktur', 'Ekonomi & UMKM', 'Kesehatan', 'Pendidikan',
    'Sosial & Keagamaan', 'Lingkungan', 'Pemuda & Olahraga', 'Lainnya')),
  status text not null default 'idea'
    check (status in ('idea', 'planned', 'active', 'paused', 'completed', 'archived')),
  owner_user_id uuid,
  start_date date,
  end_date date,
  is_seed boolean not null default false,
  deleted_at timestamptz,
  imported_from text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists idx_programs_ws_status on public.programs (workspace_id, status, start_date);
create trigger trg_programs_updated_at
  before update on public.programs
  for each row execute function public.set_updated_at();

alter table public.programs enable row level security;
create policy programs_select on public.programs
  for select using (public.is_active_member(workspace_id));
create policy programs_insert on public.programs
  for insert with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator'));
create policy programs_update on public.programs
  for update using (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator'))
  with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator'));
-- Tidak ada policy DELETE: hapus program = archiveProgram (G1-R12).

-- ----------------------------------------------------------------------------
-- events — agenda. T-7: owner_user_id NULLABLE (agenda tanpa PIC itu nyata).
-- G1-R06: program_id NULLABLE. T-8: participants + notes.
-- ----------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) >= 3 and char_length(title) <= 120),
  description text not null default '' check (char_length(description) <= 5000),
  location_text text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'planned'
    check (status in ('planned', 'confirmed', 'completed', 'cancelled')),
  owner_user_id uuid,
  program_id uuid references public.programs (id) on delete set null,
  participants jsonb not null default '[]'::jsonb,
  notes text,
  outcome_notes text,
  is_seed boolean not null default false,
  deleted_at timestamptz,
  imported_from text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists idx_events_ws_starts on public.events (workspace_id, starts_at);
create index if not exists idx_events_program on public.events (program_id);
create trigger trg_events_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

alter table public.events enable row level security;
create policy events_select on public.events
  for select using (public.is_active_member(workspace_id));
-- Member boleh kelola agenda yang ditugaskan padanya ("assigned"); Auditor
-- read-only (tanpa policy tulis).
create policy events_insert on public.events
  for insert with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator'));
create policy events_update on public.events
  for update using (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator')
    or (public.member_role(workspace_id) = 'member' and owner_user_id = auth.uid())
  )
  with check (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator')
    or (public.member_role(workspace_id) = 'member' and owner_user_id = auth.uid())
  );
-- Tidak ada policy DELETE: hapus agenda = cancelEvent (G1-R12).

-- ----------------------------------------------------------------------------
-- tasks — tugas. K-1 is_seed, K-2 deleted_at.
-- ----------------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) >= 3 and char_length(title) <= 120),
  description text check (description is null or char_length(description) <= 5000),
  status text not null default 'todo'
    check (status in ('todo', 'in_progress', 'blocked', 'done', 'cancelled')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_user_id uuid,
  created_by uuid,
  due_at timestamptz,
  program_id uuid references public.programs (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  is_seed boolean not null default false,
  deleted_at timestamptz,
  imported_from text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_tasks_ws_status_due on public.tasks (workspace_id, status, due_at);
create index if not exists idx_tasks_ws_assignee on public.tasks (workspace_id, assignee_user_id, status);
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

alter table public.tasks enable row level security;
create policy tasks_select on public.tasks
  for select using (public.is_active_member(workspace_id));
create policy tasks_insert on public.tasks
  for insert with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator'));
-- Ubah tugas: Owner/Admin/Editor/Coordinator, atau Member untuk tugas yang
-- ditugaskan kepadanya (khususnya changeTaskStatus).
create policy tasks_update on public.tasks
  for update using (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator')
    or (public.member_role(workspace_id) = 'member' and assignee_user_id = auth.uid())
  )
  with check (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator')
    or (public.member_role(workspace_id) = 'member' and assignee_user_id = auth.uid())
  );
-- Tidak ada policy DELETE: hapus tugas = changeTaskStatus(→cancelled) (G1-R12).

-- ----------------------------------------------------------------------------
-- task_status_history — riwayat status tugas (sumber "tepat waktu":
-- ada baris ke 'done' dengan changed_at <= due_at, Gate 1 §3.4 M-7).
-- Ditulis otomatis oleh trigger + server-only; tidak ada policy tulis
-- untuk peran aplikasi (Server Action memakai service-role bila menulis
-- langsung; trigger di bawah berjalan sebagai pemilik trigger).
-- ----------------------------------------------------------------------------
create table if not exists public.task_status_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  from_status text,
  to_status text not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index if not exists idx_task_status_history_task on public.task_status_history (task_id, changed_at);

alter table public.task_status_history enable row level security;
create policy task_status_history_select on public.task_status_history
  for select using (public.is_active_member(workspace_id));

-- Trigger: setiap perubahan status tasks menulis satu baris riwayat.
create or replace function public.record_task_status_change()
returns trigger
language plpgsql
as $$
begin
  if old.status is distinct from new.status then
    insert into public.task_status_history
      (workspace_id, task_id, from_status, to_status, changed_by, changed_at)
    values (new.workspace_id, new.id, old.status, new.status, auth.uid(), now());
  end if;
  return new;
end;
$$;
create trigger trg_tasks_status_history
  after update of status on public.tasks
  for each row execute function public.record_task_status_change();

-- ----------------------------------------------------------------------------
-- documents — metadata dokumen. T-6: 6 kategori, visibility default private.
-- T-8: note + file_hash (sha256) nullable. K-1 is_seed, K-2 deleted_at.
-- storage_path NULLABLE: baris seed/metadata-contoh belum punya file
-- (pola Space: metadata contoh tanpa upload). File nyata: alur 3 langkah
-- createDocumentUploadUrl → upload Storage → completeDocumentUpload.
-- ----------------------------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) >= 3 and char_length(title) <= 120),
  category text not null check (category in (
    'Identitas', 'Visi-misi', 'Program', 'Agenda/Notulen', 'Surat', 'Lainnya')),
  storage_path text,
  mime_type text,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  visibility text not null default 'private' check (visibility in ('private', 'team', 'public')),
  note text,
  file_hash text,
  uploaded_by uuid,
  is_seed boolean not null default false,
  deleted_at timestamptz,
  imported_from text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'conflict', 'error')),
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_documents_ws_created on public.documents (workspace_id, created_at desc);
create trigger trg_documents_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();

alter table public.documents enable row level security;
-- Baca mengikuti visibilitas: private → uploader + Owner/Admin;
-- team → anggota aktif; public → DITAHAN sampai S20 (G1-R08), jadi belum
-- ada cabang public di policy ini.
create policy documents_select on public.documents
  for select using (
    (visibility = 'team' and public.is_active_member(workspace_id))
    or (visibility = 'private' and (
      uploaded_by = auth.uid()
      or public.member_role(workspace_id) in ('owner', 'admin')
    ))
  );
-- Tulis: Owner/Admin/Editor; Coordinator/Member "limited" (dicek Server
-- Action; RLS di sini mengizinkan koordinator/member membuat metadata,
-- Server Action membatasi kategori/visibilitas yang boleh mereka pakai).
create policy documents_insert on public.documents
  for insert with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator', 'member'));
create policy documents_update on public.documents
  for update using (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator', 'member'))
  with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator', 'member'));
-- Hard delete dokumen diizinkan (G1-R12), Owner/Admin/Editor saja.
create policy documents_delete on public.documents
  for delete using (public.member_role(workspace_id) in ('owner', 'admin', 'editor'));

-- ============================================================================
-- Akhir 0002. Tabel: candidate_profiles, vision_mission_items, programs,
-- events, tasks, task_status_history, documents (7 tabel).
-- Total kumulatif: 14 tabel. Lanjut: 0003_audit_notifikasi.sql
-- ============================================================================
