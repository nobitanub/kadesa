import { z } from "zod";
import { rejectionReasonSchema } from "@/lib/validations/billing";

/**
 * Skema validasi aksi operator — DIPISAH dari operator-actions.ts karena
 * file server-actions hanya boleh mengekspor fungsi async (aturan build
 * Next.js). operator-actions.ts mengimpor skema dari sini.
 */

export const listPendingVerificationsSchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export const verifyManualPaymentSchema = z.object({
  payment_id: z.string().uuid(),
  decision: z.enum(["verified", "rejected"]),
  rejection_reason: rejectionReasonSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});

export const approveManualPaymentActivationSchema = z.object({
  payment_id: z.string().uuid(),
  confirm: z.literal(true),
});

export const rejectManualPaymentSchema = z.object({
  payment_id: z.string().uuid(),
  rejection_reason: rejectionReasonSchema,
  notes: z.string().trim().max(500).optional(),
});

export const reconcileManualPaymentSchema = z.object({
  invoice_id: z.string().uuid(),
  amount: z.number().int().positive(),
  bank_reference_note: z.string().trim().min(1).max(200),
  idempotency_key: z.string().uuid(),
});

export const publishPriceVersionSchema = z.object({
  plan_id: z.string().uuid(),
  total_amount: z.number().int().nonnegative(),
  installment_amount: z.number().int().nonnegative().optional().nullable(),
  installment_count: z.number().int().min(1).optional(),
  effective_from: z.string().datetime({ offset: true }).optional(),
});

export const recordManualRefundSchema = z.object({
  payment_id: z.string().uuid(),
  amount: z.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
});


export const suspendSubscriptionSchema = z.object({
  subscription_id: z.string().uuid(),
  reason: z.string().trim().min(1).max(500),
});
