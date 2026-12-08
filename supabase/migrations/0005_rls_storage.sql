-- ============================================================================
-- Kadesa — Gate 2 — Migrasi 0005: RLS lintas tabel + Storage policies
-- ============================================================================
-- Urutan   : 0005 dari 0006. Prasyarat: 0001–0004 sudah jalan.
-- Sumber   : Gate 1 §3.3 (ringkas RLS), A5 T-9 (kebijakan RLS tertulis per
--            tabel + policy Storage + larangan SELECT invitations.token_hash
--            + append-only audit), DATA_MODEL.md §6, ADR 0004.
-- Isi      : (a) larangan kolom token_hash untuk peran aplikasi;
--            (b) bucket Storage privat + policy path workspace_id/...;
--            (c) view status RLS untuk verifikasi; (d) penegasan akhir
--            bahwa semua tabel tenant sudah ber-RLS (cek di akhir file).
-- Catatan  : policy Storage berjalan di skema storage (milik Supabase).
--            Bila Dashboard menolak pembuatan bucket karena bucket sudah
--            ada, lewati bagian bucket (ON CONFLICT) dan lanjutkan policy.
--            Service-role key TIDAK PERNAH dipakai di migrasi ini.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- (a) Larangan SELECT invitations.token_hash untuk peran aplikasi (T-9).
-- Pencocokan token hanya lewat fungsi public.accept_invitation() (0001),
-- yang berjalan SECURITY DEFINER sebagai pemilik fungsi.
-- ----------------------------------------------------------------------------
revoke select (token_hash) on public.invitations from authenticated, anon;

-- ----------------------------------------------------------------------------
-- (b) Bucket Storage privat.
--  - kadesa-documents: file dokumen workspace (S15, alur signed URL).
--  - kadesa-payment-proofs: bukti bayar transfer manual (hanya Owner /
--    billing_access yang boleh baca; lihat policy di bawah).
-- Kedua bucket privat: tidak ada akses publik langsung; baca lewat signed
-- URL berjangka + cek keanggotaan di Server Action.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('kadesa-documents', 'kadesa-documents', false, 10485760,
   array['application/pdf','image/png','image/jpeg','image/webp',
         'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'text/plain','text/csv']),
  ('kadesa-payment-proofs', 'kadesa-payment-proofs', false, 5242880,
   array['application/pdf','image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

-- Hapus policy lama dengan nama yang sama supaya migrasi idempoten saat
-- dijalankan ulang (aman: DROP POLICY IF EXISTS tidak menghapus objek file).
drop policy if exists "kadesa_documents_select" on storage.objects;
drop policy if exists "kadesa_documents_insert" on storage.objects;
drop policy if exists "kadesa_documents_update" on storage.objects;
drop policy if exists "kadesa_documents_delete" on storage.objects;
drop policy if exists "kadesa_payment_proofs_select" on storage.objects;
drop policy if exists "kadesa_payment_proofs_insert" on storage.objects;
drop policy if exists "kadesa_payment_proofs_delete" on storage.objects;

-- Path objek WAJIB berawalan <workspace_id>/... (segmen pertama = UUID
-- workspace). Contoh: <workspace_id>/dokumen/<nama-file>.
-- Baca dokumen: anggota aktif workspace pemilik path.
create policy "kadesa_documents_select" on storage.objects
  for select using (
    bucket_id = 'kadesa-documents'
    and public.is_active_member((split_part(name, '/', 1))::uuid)
  );
-- Upload dokumen: Owner/Admin/Editor/Coordinator/Member aktif.
-- (Server Action createDocumentUploadUrl tetap memeriksa allowlist MIME +
-- ukuran maks sebelum menerbitkan signed URL; policy ini lapis kedua.)
create policy "kadesa_documents_insert" on storage.objects
  for insert with check (
    bucket_id = 'kadesa-documents'
    and public.member_role((split_part(name, '/', 1))::uuid)
        in ('owner', 'admin', 'editor', 'coordinator', 'member')
  );
create policy "kadesa_documents_update" on storage.objects
  for update using (
    bucket_id = 'kadesa-documents'
    and public.member_role((split_part(name, '/', 1))::uuid)
        in ('owner', 'admin', 'editor')
  )
  with check (
    bucket_id = 'kadesa-documents'
    and public.member_role((split_part(name, '/', 1))::uuid)
        in ('owner', 'admin', 'editor')
  );
create policy "kadesa_documents_delete" on storage.objects
  for delete using (
    bucket_id = 'kadesa-documents'
    and public.member_role((split_part(name, '/', 1))::uuid)
        in ('owner', 'admin', 'editor')
  );

-- Bukti bayar: baca hanya Owner / billing_access; upload oleh Owner;
-- hapus oleh Owner (bukti yang sudah diverifikasi tidak boleh dihapus
-- lewat aplikasi — Server Action menegakkannya; policy ini lapis kedua).
create policy "kadesa_payment_proofs_select" on storage.objects
  for select using (
    bucket_id = 'kadesa-payment-proofs'
    and public.has_billing_access((split_part(name, '/', 1))::uuid)
  );
create policy "kadesa_payment_proofs_insert" on storage.objects
  for insert with check (
    bucket_id = 'kadesa-payment-proofs'
    and public.is_workspace_owner((split_part(name, '/', 1))::uuid)
  );
create policy "kadesa_payment_proofs_delete" on storage.objects
  for delete using (
    bucket_id = 'kadesa-payment-proofs'
    and public.is_workspace_owner((split_part(name, '/', 1))::uuid)
  );

-- ----------------------------------------------------------------------------
-- (c) View status RLS untuk verifikasi (baca saja, untuk pengecekan Gate 2).
-- Menampilkan setiap tabel public beserta status RLS + jumlah policy.
-- ----------------------------------------------------------------------------
create or replace view public.gate2_rls_status as
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced,
  count(p.polname) as policy_count
from pg_class c
left join pg_namespace n on n.oid = c.relnamespace
left join pg_policy p on p.polrelid = c.oid
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname not like 'pg_%'
group by c.relname, c.relrowsecurity, c.relforcerowsecurity
order by c.relname;

-- ----------------------------------------------------------------------------
-- (d) Penegasan akhir: semua tabel tenant WAJIB ber-RLS. Blok ini GAGAL
-- (raise exception) bila ada tabel public yang RLS-nya belum aktif, supaya
-- migrasi tidak dinyatakan selesai dalam keadaan setengah jalan.
-- Dikecualikan: view (bukan tabel) dan tabel sistem. Tabel katalog
-- (modules, subscription_plans, subscription_price_versions) ikut dicek
-- karena RLS-nya juga diaktifkan di migrasi masing-masing.
-- ----------------------------------------------------------------------------
do $$
declare
  v_tanpa_rls text;
begin
  select string_agg(c.relname, ', ') into v_tanpa_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and c.relname not like 'pg_%'
    and c.relname not in ('gate2_rls_status')
    and c.relrowsecurity = false;
  if v_tanpa_rls is not null then
    raise exception 'RLS belum aktif pada tabel: %', v_tanpa_rls;
  end if;
  raise notice 'Pemeriksaan RLS lolos: semua tabel public sudah ber-RLS.';
end $$;

-- ============================================================================
-- Akhir 0005. Tidak ada tabel baru; yang ditambah: 2 bucket Storage,
-- 7 policy Storage, REVOKE kolom token_hash, view gate2_rls_status,
-- dan penegasan RLS akhir.
-- Lanjut: 0006_seed_sintetis.sql (HANYA dev/staging — JANGAN di produksi).
-- ============================================================================
