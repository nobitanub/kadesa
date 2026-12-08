# ADR 0012 — Entitlement Gate

- **Status:** Diterima (Gate 3, 2026-12-08)
- **Konteks:** Modul (Calon/Kades) diaktifkan lewat langganan manual. Tulis
  operasional harus diblokir sampai entitlement aktif, tetapi setup
  wizard, halaman billing, dan semua baca harus tetap bisa dipakai
  (nilai kerja G2-Q1).
- **Keputusan:**
  - `lib/entitlements/guard.ts` — `evaluateEntitlement` (murni, diuji):
    membaca `module_entitlements` + `subscriptions` dan mengembalikan
    `hasEntitlement` + alasan. `requireEntitlement` melempar
    `SUBSCRIPTION_REQUIRED` untuk Server Action; `getEntitlementStatus`
    untuk Route Handler.
  - `SETUP_ALLOWLIST`: `createWorkspace`, `setActiveWorkspace`,
    `inviteMember`, `getBillingStatus`, `getPlans`, `createCheckout`,
    `uploadPaymentProof`, `listPaymentHistory`, dan semua baca — tidak
    diblokir.
  - `modules/platform/registry.ts` HANYA katalog statis modul (nama,
    deskripsi, harga). Penegakan ada di guard, bukan registry (koreksi
    klaim docstring lama, F-08).
- **Konsekuensi:** Setiap Server Action tulis operasional memanggil
  `requireEntitlement` setelah cek membership/peran. Harga terkunci di
  `modules/billing/manual.ts`; Kades hanya skema, bukan aktivasi.
