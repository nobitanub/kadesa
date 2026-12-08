-- Rollback 0001 — hapus seluruh fondasi platform (TOTAL).
-- PERINGATAN: ini menghapus SEMUA tabel Kadesa (platform + domain +
-- audit + billing bila masih ada, karena CASCADE), semua fungsi pembantu,
-- dan katalog modul. Hanya jalankan untuk mereset total database
-- dev/staging yang masih kosong. JANGAN jalankan bila ada data nyata.
-- Urutan: jalankan dulu rollback 0006 → 0002 (data), baru file ini.

drop table if exists public.module_audit_events cascade;
drop table if exists public.workspace_modules cascade;
drop table if exists public.invitations cascade;
drop table if exists public.memberships cascade;
drop table if exists public.profiles cascade;
drop table if exists public.workspaces cascade;
drop table if exists public.modules cascade;

drop function if exists public.accept_invitation(text, uuid) cascade;
drop function if exists public.protect_workspace_owner() cascade;
drop function if exists public.forbid_audit_mutation() cascade;
drop function if exists public.has_billing_access(uuid) cascade;
drop function if exists public.is_workspace_owner(uuid) cascade;
drop function if exists public.member_role(uuid) cascade;
drop function if exists public.is_active_member(uuid) cascade;
drop function if exists public.set_updated_at() cascade;
