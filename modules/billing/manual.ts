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

/** Konstanta operasional billing manual (Gate 3, §5.8). Harga tetap dari DB. */
export const PAYMENT_WINDOW_HOURS = 72;
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DUAL_CONTROL_THRESHOLD_IDR = 1_000_000;
export const SIGNED_URL_EXPIRY_SECONDS = 900;

/** Nomor invoice: KD-YYYYMM-XXXX (XXXX = urutan bulan itu, 4 digit). */
export function invoiceNumberFor(date: Date, sequence: number): string {
  const yyyymm = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}`;
  return `KD-${yyyymm}-${String(sequence).padStart(4, "0")}`;
}

/** Akhir jendela bayar = checkout + 72 jam. */
export function paymentWindowEndsAt(from: Date): Date {
  return new Date(from.getTime() + PAYMENT_WINDOW_HOURS * 60 * 60 * 1000);
}

/** Akhir kontrak = mulai + durasi paket (bulan kalender). */
export function contractEndsAt(startsAt: Date, durationMonths: number): Date {
  const end = new Date(startsAt);
  end.setMonth(end.getMonth() + durationMonths);
  return end;
}

/** Format rupiah, mis. "Rp899.000". */
export function formatRupiah(amountIdr: number): string {
  return "Rp" + new Intl.NumberFormat("id-ID").format(amountIdr);
}

/** Jendela pengingat kedaluwarsa kontrak (hari sebelum berakhir). */
export const REMINDER_DAYS = [30, 14, 7] as const;

/**
 * S-01: jendela pengingat untuk sisa hari — ambil jendela TERDEKAT yang
 * sudah dimasuki (sisa ≤ 30 → 30, ≤ 14 → 14, ≤ 7 → 7). Di luar jendela
 * (sisa > 30) atau sudah lewat (sisa ≤ 0) → null.
 */
export function reminderKindForDaysLeft(daysLeft: number): 30 | 14 | 7 | null {
  if (daysLeft <= 0 || daysLeft > 30) return null;
  if (daysLeft <= 7) return 7;
  if (daysLeft <= 14) return 14;
  return 30;
}
