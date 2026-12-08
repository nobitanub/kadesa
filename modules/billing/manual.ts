/**
 * Billing — bounded context TERPISAH (Gate 1 §1.1 butir 7).
 * Pembayaran MANUAL dulu (G1-Q1, dipilih nobi 2026-12-08):
 * transfer manual + verifikasi manual oleh owner, TANPA provider otomatis
 * di MVP. Tidak ada webhook provider, tidak ada API key provider, tidak
 * ada auto-charge di MVP.
 *
 * Harga LOCKED (BILLING_SUBSCRIPTION_SPEC.md) — dicatat sebagai konstanta
 * tampilan saja. Checkout / invoice / cicilan / webhook = Gate 3, dan
 * skema billing Gate 2 TIDAK BOLEH dimulai sebelum G1-Q1 dijawab —
 * sudah dijawab: MANUAL. JANGAN tampilkan harga di dashboard operasional
 * (Gate 1 §2.2).
 */

export type BillingMode = "manual";

export const BILLING_MODE: BillingMode = "manual";

/** Paket Calon: fixed-term upfront, tanpa auto-renew. */
export const CANDIDATE_PACKAGES = [
  { months: 3, priceIdr: 899_000 },
  { months: 6, priceIdr: 1_490_000 },
  { months: 9, priceIdr: 1_990_000 },
  { months: 12, priceIdr: 2_390_000 },
] as const;

/** Paket Kades (Governance, pasca-MVP): kontrak 12 bulan. */
export const GOVERNANCE_PACKAGE = {
  months: 12,
  upfrontIdr: 3_600_000,
  installmentCount: 12,
  installmentIdr: 350_000,
  totalCommitmentIdr: 4_200_000,
  /** Grace keterlambatan cicilan (hari). */
  graceDays: 7,
} as const;

export type ManualPaymentStatus = "pending" | "verified" | "rejected";

/** Format rupiah, mis. "Rp899.000". */
export function formatRupiah(amountIdr: number): string {
  return "Rp" + new Intl.NumberFormat("id-ID").format(amountIdr);
}
