-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0008: Perbaikan policy (temuan QA Gate 2)
-- ============================================================================
-- Urutan   : 0008 dari 0008 (patch setelah 0007). Prasyarat: 0001–0007 sudah
--            jalan. Migrasi 0001–0007 BELUM dieksekusi di Supabase mana pun
--            saat patch ini ditulis — patch ini menimpa definisi policy
--            0001/0002, jadi urutan eksekusi tetap 0001 → 0008.
-- Sumber   : Laporan QA Gate 2 (F-02, F-03, F-13), Gate 1 §3 (matriks
--            peran G1-R05) + A5 C-4, ADR 0004 (RLS defense-in-depth).
-- Isi      : F-02 — `documents_update` kini membatasi Coordinator/Member
--            hanya pada dokumen yang ia unggah sendiri; F-03 —
--            `memberships_update`/`memberships_insert` kini menegakkan A5
--            C-4 (Admin hanya kelola Member/Editor/Coordinator; ubah
--            peran/suspend sesama Admin hanya Owner); F-13 — CHECK
--            `invitations.role` tidak lagi mengizinkan peran `admin`.
--            TIDAK ada tabel baru, TIDAK ada policy baru (3 policy
--            di-drop + dibuat ulang dengan nama yang sama) — total tetap
--            32 tabel / 66 policy.
-- Catatan  : TIDAK ada secret/key di file ini. Service-role key TIDAK
--            PERNAH dipakai di migrasi ini.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- F-02 — documents_update: Member/Coordinator hanya boleh mengubah dokumen
-- yang ia unggah sendiri (QA Gate 2: sebelumnya Member bisa mengubah
-- metadata dokumen private milik orang lain dengan menebak UUID, meski
-- tidak bisa membacanya lewat documents_select).
-- Owner/Admin/Editor tetap boleh mengubah dokumen apa pun di workspace
-- (sesuai documents_delete: Owner/Admin/Editor). Auditor tetap tidak
-- punya akses tulis. WITH CHECK memakai baris BARU, jadi Coordinator/
-- Member juga tidak bisa mengalihkan `uploaded_by` ke orang lain.
-- ----------------------------------------------------------------------------
drop policy if exists documents_update on public.documents;
create policy documents_update on public.documents
  for update using (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor')
    or (
      public.member_role(workspace_id) in ('coordinator', 'member')
      and uploaded_by = auth.uid()
    )
  )
  with check (
    public.member_role(workspace_id) in ('owner', 'admin', 'editor')
    or (
      public.member_role(workspace_id) in ('coordinator', 'member')
      and uploaded_by = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- F-03 — memberships_update / memberships_insert: tegakkan A5 C-4.
-- QA Gate 2: sebelumnya Owner/Admin boleh mengubah baris membership
-- ber-peran apa pun (trigger protect_workspace_owner hanya melindungi
-- baris Owner), sehingga Admin bisa menurunkan peran Admin lain,
-- menonaktifkannya, atau menaikkan Member menjadi Admin.
-- Kini: Owner boleh mengelola semua peran; Admin hanya boleh mengelola
-- baris ber-peran Member/Editor/Coordinator — baik sebagai baris target
-- (USING, baris LAMA) maupun sebagai peran hasil (WITH CHECK, baris
-- BARU: Admin tidak bisa menaikkan siapa pun menjadi Admin, dan tidak
-- bisa menyentuh baris Admin lain). Pengecualian ayam-telur di
-- memberships_insert (pembuat workspace membuat membership Owner untuk
-- dirinya sendiri) dipertahankan tanpa perubahan.
-- ----------------------------------------------------------------------------
drop policy if exists memberships_update on public.memberships;
create policy memberships_update on public.memberships
  for update using (
    public.member_role(workspace_id) = 'owner'
    or (
      public.member_role(workspace_id) = 'admin'
      and role in ('member', 'editor', 'coordinator')
    )
  )
  with check (
    public.member_role(workspace_id) = 'owner'
    or (
      public.member_role(workspace_id) = 'admin'
      and role in ('member', 'editor', 'coordinator')
    )
  );

drop policy if exists memberships_insert on public.memberships;
create policy memberships_insert on public.memberships
  for insert with check (
    public.member_role(workspace_id) = 'owner'
    or (
      public.member_role(workspace_id) = 'admin'
      and role in ('member', 'editor', 'coordinator')
    )
    or (
      role = 'owner' and user_id = auth.uid()
      and exists (select 1 from public.workspaces w
                  where w.id = workspace_id and w.created_by = auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- F-13 — invitations.role: hapus `admin` dari peran yang dapat diundang.
-- QA Gate 2: CHECK 0001 mengizinkan `admin`, padahal A5 C-4 menetapkan
-- Admin hanya dibuat Owner (lewat perubahan membership langsung, bukan
-- undangan). Fungsi `inviteMember` masih NOT_IMPLEMENTED, tapi skema
-- tidak boleh mengizinkannya. CHECK lama tidak bernama eksplisit di
-- 0001, jadi Postgres menamainya `invitations_role_check`.
-- Validasi aplikasi juga diperketat: `inviteMemberSchema` di
-- lib/validations/workspace.ts tidak lagi memuat `admin`.
-- ----------------------------------------------------------------------------
alter table public.invitations drop constraint if exists invitations_role_check;
alter table public.invitations
  add constraint invitations_role_check
  check (role in ('editor', 'coordinator', 'member', 'auditor'));

-- ----------------------------------------------------------------------------
-- Penegasan akhir 0008: migrasi GAGAL bila salah satu policy/constraint
-- hasil patch ini tidak ada (pola yang sama dengan penegasan akhir 0005).
-- ----------------------------------------------------------------------------
do $$
declare
  v_missing text[] := '{}';
begin
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'documents'
                   and policyname = 'documents_update') then
    v_missing := array_append(v_missing, 'documents_update');
  end if;
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'memberships'
                   and policyname = 'memberships_update') then
    v_missing := array_append(v_missing, 'memberships_update');
  end if;
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'memberships'
                   and policyname = 'memberships_insert') then
    v_missing := array_append(v_missing, 'memberships_insert');
  end if;
  if not exists (select 1 from pg_constraint
                 where conname = 'invitations_role_check') then
    v_missing := array_append(v_missing, 'invitations_role_check');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'Migrasi 0008 gagal: tidak ditemukan: %',
      array_to_string(v_missing, ', ');
  end if;
end $$;

-- ============================================================================
-- Akhir 0008. Tabel: tidak ada tabel baru. Policy diubah: documents_update,
-- memberships_update, memberships_insert (0001/0002). Constraint diubah:
-- invitations_role_check (0001). Total tetap 32 tabel / 66 policy.
-- ============================================================================
