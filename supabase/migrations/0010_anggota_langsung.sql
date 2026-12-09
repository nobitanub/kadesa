-- ============================================================================
-- Kadesa — Anggota langsung (2026-12-09)
-- Model baru: owner/admin membuatkan akun anggota (username + kata
-- sandi sementara), menggantikan undangan email yang terlalu ribet
-- untuk pengguna gaptek. Keamanan tetap di backend.
--
-- Isi:
--   (1) profiles.username (unik global, case-insensitive) — identitas
--       login anggota; akun Auth memakai email sintetis internal
--       <username>@anggota.kadesa.test.
--   (2) profiles.must_change_password — wajib ganti kata sandi
--       sementara saat login pertama / setelah reset oleh owner.
--   (3) Trigger penjaga: username & must_change_password hanya boleh
--       diubah service role (server action tepercaya) / postgres —
--       pengguna biasa tidak bisa mengubahnya lewat policy
--       profiles_update yang mengizinkan update profil sendiri.
-- Tabel invitations TIDAK dihapus (data lama dibiarkan dorman);
-- alur undangan email tidak lagi dipakai aplikasi.
-- Idempoten sebisa mungkin; aman dijalankan ulang.
-- ============================================================================

-- (1)+(2) Kolom baru ---------------------------------------------------------
alter table public.profiles
  add column if not exists username text;

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

-- Format username: huruf kecil/angka/titik/underscore, 3–30 karakter,
-- diawali huruf/angka (selaras lib/auth/username.ts).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_username_format'
  ) then
    alter table public.profiles
      add constraint profiles_username_format
      check (username is null or username ~ '^[a-z0-9][a-z0-9._]{2,29}$');
  end if;
end $$;

-- Unik global, case-insensitive (username disimpan huruf kecil oleh
-- aplikasi; lower() menjaga bila ada jalur tulis lain).
create unique index if not exists profiles_username_unique_idx
  on public.profiles (lower(username))
  where username is not null;

-- (3) Trigger penjaga kolom anggota -----------------------------------------
create or replace function public.guard_profile_member_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Service role (server action) dan peran DB tepercaya boleh mengubah.
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.username is not null or new.must_change_password then
      raise exception 'username dan must_change_password hanya dapat diatur server';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.username is distinct from old.username
       or new.must_change_password is distinct from old.must_change_password then
      raise exception 'username dan must_change_password hanya dapat diatur server';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_member_fields on public.profiles;
create trigger trg_guard_profile_member_fields
  before insert or update on public.profiles
  for each row execute function public.guard_profile_member_fields();

-- Penegasan akhir -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'username'
  ) then
    raise exception 'Pemeriksaan 0010 gagal: profiles.username tidak ada';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'must_change_password'
  ) then
    raise exception 'Pemeriksaan 0010 gagal: profiles.must_change_password tidak ada';
  end if;
  raise notice 'Pemeriksaan 0010 lolos: username + must_change_password + trigger penjaga aktif';
end $$;
