-- Rollback 0003 — hapus audit_logs dan notifications.
-- PERINGATAN: menghapus SELURUH jejak audit. Hanya jalankan di dev/staging
-- sebelum ada data nyata. Di lingkungan berisi data, JANGAN rollback 0003
-- tanpa persetujuan dan cadangan (retensi audit mengikuti legal review).

drop table if exists public.notifications cascade;
drop table if exists public.audit_logs cascade;
