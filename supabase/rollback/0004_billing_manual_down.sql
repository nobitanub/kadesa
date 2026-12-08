-- Rollback 0004 — hapus 13 tabel billing (MODE MANUAL).
-- PERINGATAN: menghapus SEMUA data langganan/invoice/pembayaran.
-- Hanya jalankan bila billing belum dipakai (belum ada kontrak nyata).
-- Urutan penghapusan mengikuti dependensi FK (anak dulu, baru induk).
-- Setelah ini, katalog harga ikut terhapus; jalankan ulang 0004 untuk
-- mengembalikannya.

drop table if exists public.subscription_audit_logs cascade;
drop table if exists public.subscription_addons cascade;
drop table if exists public.subscription_refunds cascade;
drop table if exists public.module_entitlements cascade;
drop table if exists public.subscription_events cascade;
drop table if exists public.subscription_renewal_consents cascade;
drop table if exists public.payment_webhook_events cascade;
drop table if exists public.subscription_payments cascade;
drop table if exists public.subscription_installments cascade;
drop table if exists public.subscription_invoices cascade;
drop table if exists public.subscriptions cascade;
drop table if exists public.subscription_price_versions cascade;
drop table if exists public.subscription_plans cascade;
