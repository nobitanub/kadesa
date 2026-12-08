# ADR 0011 — Skema Billing untuk Pembayaran Manual (tanpa Provider di MVP)

- Status: Diajukan (Gate 2)
- Tanggal: 2026-12-08
- Penulis: A3 — Solution Architect (Gate 2)
- Terkait: DATA_MODEL §8, BILLING_SUBSCRIPTION_SPEC.md, API_CONTRACT §8,
  Gate 1 G1-Q1 (dijawab nobi 2026-12-08), G1-R04, A5 T-14 (dual-control)

## Konteks

G1-Q1 dijawab nobi 2026-12-08: **pembayaran MANUAL dulu** — transfer manual
+ verifikasi manual oleh owner, tanpa provider otomatis di MVP. Webhook
provider DITUNDA. G1-R04 mengizinkan Gate 2 mulai dari fondasi non-billing,
tetapi karena G1-Q1 kini dijawab, pekerjaan skema billing di Gate 2
**boleh dimulai** — dirancang untuk manual, bukan untuk provider.

Implikasi yang mengikat dari jawaban ini:

- Tidak ada provider yang dipilih, tidak ada webhook signature yang bisa
  diuji, tidak ada tokenisasi/kartu. Seluruh API_CONTRACT §8 yang menyebut
  provider (`POST /api/payments/webhooks/{provider}`, signature
  verification, replay webhook) **tidak dibangun di Gate 2 maupun Gate 3
  MVP** — ditunda sampai nobi memilih provider pasca-MVP.
- Yang dibangun di Gate 2: **skema** (13 tabel DATA_MODEL §8) + katalog
  harga + alur verifikasi manual + rekonsiliasi manual. Checkout end-to-end
  tetap Gate 3, tetapi di atas fondasi manual ini, bukan fondasi provider.
- Harga locked (DATA_MODEL §8): Calon 3/6/9/12 bln Rp899rb/1,49jt/1,99jt/
  2,39jt, fixed-term upfront, tanpa auto-renew; Kades 12 bln Rp3,6jt
  upfront atau 12×Rp350rb (total komitmen Rp4,2jt), grace cicilan 7 hari.
  Harga tidak pernah datang dari client.

## Keputusan

### 1. Skema: 13 tabel DATA_MODEL §8 dibangun di Gate 2, webhook ditunda

Ketiga belas tabel dibangun di migrasi billing Gate 2
(`subscription_plans`, `subscription_price_versions`, `subscriptions`,
`subscription_invoices`, `subscription_installments`,
`subscription_payments`, `payment_webhook_events`,
`subscription_renewal_consents`, `subscription_events`,
`module_entitlements`, `subscription_refunds`, `subscription_addons`,
`subscription_audit_logs`):

- `payment_webhook_events` **dibuat tabelnya tetapi tidak dipakai** di MVP
  (tidak ada route webhook, tidak ada ingestion). Alasan dibuat: agar
  penambahan provider pasca-MVP adalah penambahan route + handler, bukan
  migrasi skema yang mengubah kontrak. Tabel kosong di MVP adalah utang
  yang disengaja dan dicatat — bukan fitur yang setengah jadi.
- Semua jumlah uang BIGINT rupiah; snapshot kontrak immutable
  (`plan_code_snapshot`, `plan_name_snapshot`, `contract_amount`,
  `price_version_id`, `terms_version`); status langganan/invoice/
  pembayaran/cicilan independen (DATA_MODEL §8).
- RLS billing: pelanggan membaca langganan/invoice/pembayaran hanya untuk
  workspace yang ia berhak; anggota tim **tanpa** capability billing tidak
  melihat info finansial apa pun (A5 T-3: capability billing eksplisit,
  default Owner). Katalog harga boleh dibaca publik; publikasi harga dan
  rekonsiliasi hanya operasi server admin.

### 2. Alur pembayaran manual (status + verifikasi)

Satu-satunya metode bayar MVP: `manual_transfer`. Alur status:

```
checkout (Gate 3) → subscription: awaiting_payment
                 → invoice: issued (jumlah = snapshot harga, server yang hitung)
                 → pengguna transfer + lapor (menyertakan referensi transfer)
                 → subscription_payments: reported (status: pending_verification)
                 → verifikasi manual → verified → invoice: paid
                 → subscription: active + module_entitlements diberikan
```

- Jumlah yang dibayar **tidak pernah** dipercaya dari client: server
  membandingkan nominal laporan dengan snapshot invoice; mismatch →
  ditolak + diaudit (prinsip yang sama dengan webhook amount-mismatch di
  BILLING_SPEC, diterapkan ke laporan manual).
- Bukti transfer: pengguna melampirkan referensi transfer (teks: bank,
  tanggal, nomor referensi — **bukan** foto struk di Gate 2; unggah bukti
  sebagai file adalah keputusan terbuka K-7). Referensi disimpan di
  `subscription_payments` sebagai metadata allowlist, bukan sebagai file.
- Entitlement (`module_entitlements`) hanya diberikan setelah pembayaran
  **terverifikasi**, bukan saat laporan masuk. Tidak ada akses berbayar
  atas dasar laporan yang belum diverifikasi.
- Cicilan Kades: setiap cicilan punya invoice + jadwal sendiri; telat →
  grace 7 hari → `past_due`/`suspended`; **data tidak pernah dihapus**
  sebagai efek samping (G1-R12, MASTER §8). Perpanjangan = pembelian
  manual baru (renewal manual; auto-renew default OFF, consent tercatat
  dan bisa dimatikan — untuk Calon auto-renew tidak ada sama sekali).

### 3. Dual-control untuk verifikasi & rekonsiliasi (A5 T-14)

- Pencatat pembayaran (yang menginput verifikasi) dan penyetuju **harus
  dua pengguna berbeda** — diberlakukan server-side di aksi verifikasi
  (`verifyManualPayment`): `verified_by ≠ reported_by` bila pelapor
  adalah anggota workspace; bila pelapor adalah pelanggan eksternal
  (bukan anggota), verifikator harus anggota dengan capability billing
  dan bukan pencatat entri yang sama.
- Pengecualian yang **belum diputuskan** dan menjadi Keputusan Terbuka K-6:
  workspace beranggotakan satu orang (hanya Owner) tidak punya orang
  kedua untuk dual-control. Opsi: (a) Owner boleh verifikasi sendiri
  dengan audit yang ditandai `single_member_exception`; (b) verifikasi
  ditahan sampai ada Admin kedua. ADR ini tidak memutuskan — A0/nobi yang
  memutuskan.
- Rekonsiliasi manual (`POST /api/billing/reconcile`, restricted admin +
  audit) adalah operasi server yang membandingkan invoice vs pembayaran
  terverifikasi; setiap jalan rekonsiliasi menulis
  `subscription_audit_logs`. Tidak ada edit destruktif data finansial —
  koreksi hanya lewat compensating event/refund (`subscription_refunds`).

### 4. Operasi billing Gate 2 vs Gate 3

Gate 2 (fondasi — skema + server helpers, tanpa UI checkout):

- Migrasi 13 tabel + RLS + indeks + seed katalog harga
  (`subscription_plans` + `subscription_price_versions` pertama, dari
  harga locked; perubahan katalog hanya untuk checkout mendatang).
- Helper server: hitung jumlah dari snapshot harga, bandingkan nominal
  laporan, tentukan status invoice/cicilan/langganan, tulis
  `subscription_audit_logs`.
- Operasi baca yang disiapkan: `listSubscriptionPlans`,
  `getMySubscriptions`, `getSubscriptionDetails`, `listInvoices`,
  `getInstallmentSchedule` (kontrak API_CONTRACT §8, implementasi baca
  di Gate 2, UI di Gate 3).

Gate 3 (bukan Gate 2 — dicatat supaya tidak dikerjakan sekarang):

- `createCheckout` (manual), lapor pembayaran, `verifyManualPayment`,
  `requestManualRenewal`, `enableAutoRenew`/`disableAutoRenew` (Kades
  saja, opt-in), `requestDataExport`, UI paket/invoice/jadwal cicilan/
  riwayat pembayaran, pengingat renewal (job idempotent), expiry →
  arsip.
- **Tidak dibangun sama sekali di MVP:** route webhook provider,
  signature verification provider, auto-charge, simulasi auto-charge.

### 5. Variabel environment (koreksi D-4)

- `.env.example` Gate 2 **tidak** berisi variabel provider/webhook secret
  (tidak ada provider). Sebagai gantinya berisi placeholder berkomentar:
  `PAYMENT_PROVIDER` (kosong — "diisi setelah provider dipilih
  pasca-MVP"), `PAYMENT_WEBHOOK_SECRET` (kosong, sama). Ini menutup D-4
  tanpa mengarang provider.
- Variabel billing manual yang ada di Gate 2: tidak ada secret baru.
  Rekening tujuan transfer adalah **data operasional workspace**, bukan
  secret aplikasi — disimpan di pengaturan workspace (bukan `.env`),
  hanya dibaca pemilik workspace yang berhak, dan tidak pernah
  ditampilkan di dashboard operasional (Gate 1 §2.2: jangan tampilkan
  harga di dashboard operasional).

## Konsekuensi

- Gate 3 (checkout) dapat dibangun tanpa menunggu provider — launch gate
  billing tidak lagi memblokir MVP, sesuai jawaban nobi atas G1-Q1.
- Bila provider dipilih pasca-MVP, yang ditambah: route webhook +
  ingestion `payment_webhook_events` + handler idempotent + variabel env.
  Skema dan alur manual tetap berlaku berdampingan (manual tidak dihapus;
  pelanggan yang sudah bayar manual tidak dipaksa pindah).
- Risiko yang dicatat: verifikasi manual bergantung pada manusia (lambat,
  bisa salah); mitigasinya adalah dual-control (§3) + audit log + nominal
  yang diperiksa server (§2). Risiko ini diterima nobi lewat pilihan
  manual itu sendiri.
- Matriks uji billing 20 butir (Gate 1 §5.2) tetap berlaku, dengan
  penyesuaian: butir replay webhook/signature diuji **pasca-MVP** saat
  provider ada; butir manual (grace 7 hari, tanpa hapus data, tanpa
  auto-charge, consent tidak prechecked) diuji di Gate 3/5.
