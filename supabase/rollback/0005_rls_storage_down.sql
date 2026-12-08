-- Rollback 0005 — hapus policy Storage, kembalikan akses kolom token_hash,
-- dan hapus view gate2_rls_status.
-- Catatan: bucket TIDAK dihapus di sini (bucket berisi file tidak bisa
-- dihapus; hapus file dulu lewat Dashboard > Storage bila memang perlu,
-- lalu: delete from storage.buckets where id in
-- ('kadesa-documents','kadesa-payment-proofs');).
-- Policy RLS pada tabel tetap AKTIF (dibuat di 0001–0004, bukan di 0005).

drop policy if exists "kadesa_documents_select" on storage.objects;
drop policy if exists "kadesa_documents_insert" on storage.objects;
drop policy if exists "kadesa_documents_update" on storage.objects;
drop policy if exists "kadesa_documents_delete" on storage.objects;
drop policy if exists "kadesa_payment_proofs_select" on storage.objects;
drop policy if exists "kadesa_payment_proofs_insert" on storage.objects;
drop policy if exists "kadesa_payment_proofs_delete" on storage.objects;

drop view if exists public.gate2_rls_status;

grant select (token_hash) on public.invitations to authenticated;
