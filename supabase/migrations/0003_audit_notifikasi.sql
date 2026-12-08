-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0003: Audit log & notifikasi
-- ============================================================================
-- Urutan   : 0003 dari 0006. Prasyarat: 0001, 0002 sudah jalan.
-- Sumber   : Gate 1 §3.1 (lintas domain), §4.1 butir 9 (audit append-only),
--            §5.5 (S19 Audit log wajib P0), ADR 0007 (notifikasi in-app,
--            tanpa push di MVP; badge = jumlah read_at IS NULL),
--            A5 T-9/T-10 (RLS per tabel + retensi audit tertulis).
-- Catatan  : kedua tabel ini append-only / tulis server-only: tidak ada
--            policy INSERT/UPDATE/DELETE untuk peran aplikasi. Server Action
--            menulis memakai service-role key di sisi server (bukan browser).
--            Retensi audit: kebijakan retensi mengikuti legal review
--            (UU PDP 27/2022) yang BELUM selesai — sampai ada keputusan,
--            audit log TIDAK dihapus otomatis (T-10).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- audit_logs — jejak audit lintas domain (append-only).
-- metadata: allowlist saja; jangan simpan secret / rekaman pribadi utuh.
-- ----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_user_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_ws_created on public.audit_logs (workspace_id, created_at desc);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_user_id, created_at desc);

alter table public.audit_logs enable row level security;
-- Baca: Owner/Admin/Auditor (API_CONTRACT §3: View audit logs).
create policy audit_logs_select on public.audit_logs
  for select using (public.member_role(workspace_id) in ('owner', 'admin', 'auditor'));

-- Append-only: larang UPDATE/DELETE lewat trigger (lapis kedua setelah RLS
-- yang memang tidak memberi policy tulis apa pun untuk peran aplikasi).
create trigger trg_audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.forbid_audit_mutation();

-- ----------------------------------------------------------------------------
-- notifications — notifikasi in-app (ADR 0007). Tanpa push di MVP.
-- Badge lonceng = count(read_at IS NULL) untuk penerima (G1-R13).
-- Preferensi notifikasi tinggal di workspaces.notification_prefs (G1-R07).
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  recipient_user_id uuid not null,
  type text not null,
  title text not null check (char_length(title) >= 1 and char_length(title) <= 200),
  body text not null default '' check (char_length(body) <= 2000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_recipient on public.notifications (recipient_user_id, read_at, created_at desc);
create index if not exists idx_notifications_ws on public.notifications (workspace_id, created_at desc);

alter table public.notifications enable row level security;
-- Baca: hanya penerima sendiri (bukan seluruh anggota workspace).
create policy notifications_select on public.notifications
  for select using (
    recipient_user_id = auth.uid()
    and public.is_active_member(workspace_id)
  );
-- Ubah: hanya penerima sendiri, dan hanya untuk menandai dibaca
-- (markNotificationRead / markAllNotificationsRead). Kolom lain tidak
-- boleh diubah lewat policy ini — validasi Server Action menegakkannya.
create policy notifications_update on public.notifications
  for update using (
    recipient_user_id = auth.uid()
    and public.is_active_member(workspace_id)
  )
  with check (
    recipient_user_id = auth.uid()
    and public.is_active_member(workspace_id)
  );
-- INSERT server-only (tidak ada policy INSERT untuk peran aplikasi):
-- notifikasi dibuat oleh Server Action / job terjadwal, bukan oleh client.

-- ============================================================================
-- Akhir 0003. Tabel: audit_logs, notifications (2 tabel).
-- Total kumulatif: 16 tabel (seluruh 16 tabel aktif Gate 1 §3.1).
-- Tabel dorman resident_contacts SENGAJA TIDAK dibuat (gated, menunggu
-- privacy/legal review eksplisit + keputusan nobi G1-Q15).
-- Lanjut: 0004_billing_manual.sql
-- ============================================================================
