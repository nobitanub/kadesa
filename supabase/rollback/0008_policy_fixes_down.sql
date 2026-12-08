-- ============================================================================
-- Kadesa — Gate 2 — Rollback 0008: kembalikan policy 0001/0002 semula
-- ============================================================================
-- Mengembalikan keadaan sebelum 0008_policy_fixes.sql:
--   - documents_update: semua peran (owner/admin/editor/coordinator/member)
--     boleh mengubah dokumen apa pun (keadaan F-02 sebelum diperbaiki).
--   - memberships_update / memberships_insert: Owner/Admin boleh mengelola
--     semua peran (keadaan F-03 sebelum diperbaiki; trigger
--     protect_workspace_owner tetap melindungi baris Owner).
--   - invitations_role_check: `admin` kembali diizinkan diundang
--     (keadaan F-13 sebelum diperbaiki).
-- Hanya untuk dev/staging sebelum ada data nyata; jangan dipakai bila
-- sudah ada data nyata (mengembalikan celah F-02/F-03/F-13).
-- ============================================================================

-- F-02 (kembalikan): documents_update tanpa syarat uploaded_by.
drop policy if exists documents_update on public.documents;
create policy documents_update on public.documents
  for update using (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator', 'member'))
  with check (public.member_role(workspace_id) in ('owner', 'admin', 'editor', 'coordinator', 'member'));

-- F-03 (kembalikan): memberships_update Owner/Admin tanpa batas peran target.
drop policy if exists memberships_update on public.memberships;
create policy memberships_update on public.memberships
  for update using (public.member_role(workspace_id) in ('owner', 'admin'))
  with check (public.member_role(workspace_id) in ('owner', 'admin'));

-- F-03 (kembalikan): memberships_insert Owner/Admin tanpa batas peran.
drop policy if exists memberships_insert on public.memberships;
create policy memberships_insert on public.memberships
  for insert with check (
    public.member_role(workspace_id) in ('owner', 'admin')
    or (
      role = 'owner' and user_id = auth.uid()
      and exists (select 1 from public.workspaces w
                  where w.id = workspace_id and w.created_by = auth.uid())
    )
  );

-- F-13 (kembalikan): CHECK invitations.role mengizinkan `admin` lagi.
alter table public.invitations drop constraint if exists invitations_role_check;
alter table public.invitations
  add constraint invitations_role_check
  check (role in ('admin', 'editor', 'coordinator', 'member', 'auditor'));

-- ============================================================================
-- Akhir rollback 0008.
-- ============================================================================
