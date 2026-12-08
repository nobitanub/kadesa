import { describe, expect, it } from "vitest";
import { toSlug } from "@/lib/slug";
import {
  CANDIDATE_PACKAGES,
  GOVERNANCE_PACKAGE,
  PAYMENT_WINDOW_HOURS,
  contractEndsAt,
  formatRupiah,
  invoiceNumberFor,
  paymentWindowEndsAt,
} from "@/modules/billing/manual";
import {
  completePaymentProofUploadSchema,
  createManualCheckoutSchema,
} from "@/lib/validations/billing";

const CONSENTS = { terms: true, refund_policy: true, retention_summary: true };
const UUID = "11111111-1111-4111-8111-111111111111";

describe("toSlug", () => {
  it("huruf kecil, spasi jadi strip", () => {
    expect(toSlug("Desa Sukamaju")).toBe("desa-sukamaju");
  });

  it("tanda baca + spasi ganda dibersihkan", () => {
    expect(toSlug("  Desa  Sukamaju! ")).toBe("desa-sukamaju");
  });

  it("kosong → fallback", () => {
    expect(toSlug("")).toBe("workspace");
    expect(toSlug("!!!")).toBe("workspace");
  });

  it("diakritik dinormalisasi (é → e) supaya slug aman URL", () => {
    expect(toSlug("Dusun Élore")).toBe("dusun-elore");
  });
});

describe("billing — harga TERKUNCI + state machine waktu", () => {
  it("paket Calon 3/6/9/12 bln sesuai harga terkunci", () => {
    expect(CANDIDATE_PACKAGES).toEqual([
      { months: 3, priceIdr: 899_000 },
      { months: 6, priceIdr: 1_490_000 },
      { months: 9, priceIdr: 1_990_000 },
      { months: 12, priceIdr: 2_390_000 },
    ]);
  });

  it("paket Kades: Rp3,6jt/thn atau 12×Rp350rb", () => {
    expect(GOVERNANCE_PACKAGE.upfrontIdr).toBe(3_600_000);
    expect(GOVERNANCE_PACKAGE.installmentCount).toBe(12);
    expect(GOVERNANCE_PACKAGE.installmentIdr).toBe(350_000);
    expect(GOVERNANCE_PACKAGE.totalCommitmentIdr).toBe(4_200_000);
    expect(GOVERNANCE_PACKAGE.graceDays).toBe(7);
  });

  it("nomor invoice KD-YYYYMM-XXXX", () => {
    expect(invoiceNumberFor(new Date(2026, 11, 8), 1)).toBe("KD-202612-0001");
    expect(invoiceNumberFor(new Date(2026, 0, 5), 27)).toBe("KD-202601-0027");
  });

  it("jendela bayar tepat 72 jam", () => {
    expect(PAYMENT_WINDOW_HOURS).toBe(72);
    const from = new Date("2026-12-08T05:00:00Z");
    expect(paymentWindowEndsAt(from).toISOString()).toBe(
      "2026-12-11T05:00:00.000Z",
    );
  });

  it("akhir kontrak = mulai + durasi bulan kalender", () => {
    expect(contractEndsAt(new Date(2026, 11, 8), 3).toISOString()).toBe(
      new Date(2027, 2, 8).toISOString(),
    );
    expect(contractEndsAt(new Date(2026, 11, 8), 12).toISOString()).toBe(
      new Date(2027, 11, 8).toISOString(),
    );
  });

  it("format rupiah", () => {
    expect(formatRupiah(899_000)).toBe("Rp899.000");
  });

  it("checkout: modul Kades diterima skema, aktivasi ditolak di aksi (bukan skema)", () => {
    // Skema hanya memvalidasi bentuk; penolakan aktivasi Kades ada di
    // createManualCheckout (actions) — dicatat di ADR 0013.
    const base = {
      plan_id: UUID,
      billing_frequency: "upfront",
      accepted_terms_version: "v1",
      consents: CONSENTS,
      idempotency_key: UUID,
    };
    expect(
      createManualCheckoutSchema.safeParse({ ...base, module_type: "candidate" }).success,
    ).toBe(true);
    expect(
      createManualCheckoutSchema.safeParse({ ...base, module_type: "lain" }).success,
    ).toBe(false);
  });

  it("complete bukti butuh payment_id + storage_path + size_bytes", () => {
    expect(
      completePaymentProofUploadSchema.safeParse({
        payment_id: UUID,
        storage_path: "ws/sub/pay/bukti.png",
        size_bytes: 123_456,
      }).success,
    ).toBe(true);
    expect(
      completePaymentProofUploadSchema.safeParse({ payment_id: UUID }).success,
    ).toBe(false);
    expect(
      completePaymentProofUploadSchema.safeParse({
        payment_id: UUID,
        storage_path: "ws/sub/pay/bukti.png",
        size_bytes: 6 * 1024 * 1024,
      }).success,
    ).toBe(false);
  });
});
