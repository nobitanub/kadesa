-- ============================================================================
-- Kadesa — Rollback 0010 anggota langsung (HANYA dev/staging, sebelum
-- ada akun anggota nyata; menghapus username + flag ganti kata sandi).
-- ============================================================================

drop trigger if exists trg_guard_profile_member_fields on public.profiles;
drop function if exists public.guard_profile_member_fields();
drop index if exists public.profiles_username_unique_idx;
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles drop column if exists must_change_password;
alter table public.profiles drop column if exists username;
