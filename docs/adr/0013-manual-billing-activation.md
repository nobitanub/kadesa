# ADR 0013 — Aktivasi Billing Manual

- **Status:** Diterima (Gate 3, 2026-12-08)
- **Konteks:** MVP memakai pembayaran manual (transfer + verifikasi
  operator), tanpa provider billing/webhook (G1-R04). Operator adalah
  platform admin (`platform_admins`), bukan anggota workspace.
- **Keputusan:**
  - Checkout membuat `subscription` (`pending_payment`) + `subscription_invoice`
    (jendela bayar 72 jam) + `subscription_contract` (draft) + baris
    `subscription_payments` placeholder (pending, tanpa bukti) agar unggah
    bukti punya `payment_id` stabil.
  - Bukti bayar: alur 3 langkah ke bucket privat `kadesa-payment-proofs`
    (maks 5 MB, pdf/png/jpeg/webp, magic-byte), lalu `submitPaymentProof`
    (satu bukti aktif per faktur; bukti lama `superseded`).
  - Verifikasi dual-control: `verifyPayment` (scope `billing_verify`)
    lalu `approvePayment` (scope `billing_approve`, ambang Rp1.000.000 —
    di bawah ambang, approver boleh `billing_verify`/`billing_approve`
    sebagai operator kedua; di atas ambang, `billing_approve` wajib) —
    dan keduanya harus operator BERBEDA (`DUAL_CONTROL_VIOLATION`).
    Aktivasi memakai transaksi dua-fase idempoten via `idempotency_key`.
  - Penolakan (`rejectPayment`) butuh alasan; invoice expired → void
    (bukan hapus) oleh job `billing-lifecycle`; data tidak pernah dihapus
    karena expiry.
  - Harga terkunci (Calon 3/6/9/12 bln Rp899rb/1,49jt/1,99jt/2,39jt;
    Kades Rp3,6jt/thn atau 12×Rp350rb) — `publishPriceVersion` membuat
    versi baru tanpa mengubah versi aktif yang sudah dipakai kontrak.
  - Audit platform-level (mis. publish harga) tidak punya tabel audit
    ber-workspace yang cocok (`subscription_audit_logs.workspace_id`
    ber-FK ke workspaces) — jejaknya ada di `subscription_price_versions`;
    tabel audit platform dicatat sebagai hutang Gate 4.
- **Konsekuensi:** Semua aksi operator butuh AAL2 + scope platform.
  Operator tidak pernah melihat antrean tanpa scope `billing_verify`
  atau `billing_approve`.
