import { z } from "zod";
import { PAYMENT_PROOF_MIME_ALLOWLIST, PAYMENT_PROOF_MAX_BYTES } from "@/lib/validations/document";

export const checkoutConsentsSchema = z.object({
  terms: z.literal(true, { errorMap: () => ({ message: "Syarat dan ketentuan wajib disetujui." }) }),
  refund_policy: z.literal(true, { errorMap: () => ({ message: "Kebijakan refund wajib disetujui." }) }),
  retention_summary: z.literal(true, { errorMap: () => ({ message: "Ringkasan arsip/retensi wajib disetujui." }) }),
});

export type CheckoutConsents = z.infer<typeof checkoutConsentsSchema>;

export const createManualCheckoutSchema = z.object({
  module_type: z.enum(["candidate", "village_governance"]),
  plan_id: z.string().uuid(),
  billing_frequency: z.literal("upfront"),
  accepted_terms_version: z.string().trim().min(1).max(50),
  consents: checkoutConsentsSchema,
  idempotency_key: z.string().uuid(),
});

export type CreateManualCheckoutInput = z.infer<typeof createManualCheckoutSchema>;

export const cancelManualCheckoutSchema = z.object({
  subscription_id: z.string().uuid(),
  confirm: z.literal(true),
});

export type CancelManualCheckoutInput = z.infer<typeof cancelManualCheckoutSchema>;

export const createPaymentProofUploadUrlSchema = z.object({
  payment_id: z.string().uuid(),
  mime_type: z.enum(PAYMENT_PROOF_MIME_ALLOWLIST),
  size_bytes: z.number().int().min(1).max(PAYMENT_PROOF_MAX_BYTES),
  file_name: z.string().trim().min(1).max(120),
});

export type CreatePaymentProofUploadUrlInput = z.infer<typeof createPaymentProofUploadUrlSchema>;

export const completePaymentProofUploadSchema = z.object({
  payment_id: z.string().uuid(),
  storage_path: z.string().min(1).max(300),
  size_bytes: z.number().int().min(1).max(PAYMENT_PROOF_MAX_BYTES),
  bank_reference_note: z.string().trim().max(200).optional(),
});

export type CompletePaymentProofUploadInput = z.infer<typeof completePaymentProofUploadSchema>;

export const requestManualRenewalSchema = z.object({
  subscription_id: z.string().uuid(),
  plan_id: z.string().uuid(),
  accepted_terms_version: z.string().trim().min(1).max(50),
  consents: checkoutConsentsSchema,
  idempotency_key: z.string().uuid(),
});

export type RequestManualRenewalInput = z.infer<typeof requestManualRenewalSchema>;

export const requestManualRefundSchema = z.object({
  payment_id: z.string().uuid(),
  amount: z.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
});

export type RequestManualRefundInput = z.infer<typeof requestManualRefundSchema>;

export const enableAutoRenewSchema = z.object({
  subscription_id: z.string().uuid(),
  terms_version: z.string().trim().min(1).max(50),
  renewal_amount: z.number().int().nonnegative(),
});

export type EnableAutoRenewInput = z.infer<typeof enableAutoRenewSchema>;

export const disableAutoRenewSchema = z.object({
  subscription_id: z.string().uuid(),
});

export type DisableAutoRenewInput = z.infer<typeof disableAutoRenewSchema>;

export const requestDataExportSchema = z.object({
  scope: z.literal("workspace"),
  format: z.literal("csv"),
});

export type RequestDataExportInput = z.infer<typeof requestDataExportSchema>;

/** Alasan penolakan pembayaran terstruktur (§4.4 migrasi 0009). */
export const rejectionReasonSchema = z.enum([
  "amount_mismatch",
  "proof_unreadable",
  "no_matching_transfer",
  "duplicate_payment",
  "other",
]);

export type RejectionReason = z.infer<typeof rejectionReasonSchema>;
