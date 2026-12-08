"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser, requireAal2 } from "@/lib/auth/session";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  hasPlatformScope,
  approverScopeAllowed,
  type PlatformScope,
} from "@/lib/entitlements/operator";
import { contractEndsAt } from "./manual";
import { writeSubscriptionAudit, writeSubscriptionEvent } from "@/lib/audit/write";
import { writeAuditLog, writePlatformAuditLog } from "@/lib/audit/write";
import { notifyBillingOwner } from "@/lib/notifications/notify";
import { z } from "zod";
import {
  listPendingVerificationsSchema,
  verifyManualPaymentSchema,
  approveManualPaymentActivationSchema,
  rejectManualPaymentSchema,
  reconcileManualPaymentSchema,
  publishPriceVersionSchema,
  recordManualRefundSchema,
  suspendSubscriptionSchema,
} from "./operator-schemas";

/**
 * Billing operator — §5.8 arsitektur (operator-actions.ts).
 * Operator platform BUKAN peran workspace: scope dicek lewat
 * platform_admins (service-role) + AAL2 wajib (G3-R19/R20).
 * Dual-control (G3-R08) berlaku untuk SEMUA nominal; ambang Rp1.000.000
 * mengatur scope penyetuju. verified_by ≠ approved_by ditegakkan di
 * approveManualPaymentActivation. Operator TIDAK PERNAH membaca data
 * operasional workspace customer (tugas/dokumen/agenda).
 */

async function requireOperator(
  scope: PlatformScope | PlatformScope[],
): Promise<{ userId: string }> {
  const user = await requireUser();
  await requireAal2();
  const scopes = Array.isArray(scope) ? scope : [scope];
  let allowed = false;
  for (const s of scopes) {
    if (await hasPlatformScope(user.id, s)) allowed = true;
  }
  if (!allowed) throw new Error("FORBIDDEN");
  return { userId: user.id };
}

export async function listPendingVerifications(
  input: z.infer<typeof listPendingVerificationsSchema> = {},
): Promise<
  ActionResult<
    {
      paymentId: string;
      subscriptionId: string;
      workspaceId: string;
      invoiceNumber: string;
      amount: number;
      bankReferenceNote: string | null;
      proofStoragePath: string | null;
      createdAt: string;
    }[]
  >
> {
  try {
    await requireOperator(["billing_verify", "billing_approve"]);
    const admin = createAdminClient();
    const { data } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, workspace_id, invoice_id, amount, bank_reference_note, proof_storage_path, created_at")
      .eq("verification_status", "pending")
      .not("proof_storage_path", "is", null)
      .order("created_at", { ascending: true })
      .limit(input.limit ?? 20);
    const rows = (data ?? []) as Record<string, unknown>[];
    const invoiceIds = rows.map((r) => r.invoice_id as string);
    const { data: invoices } =
      invoiceIds.length > 0
        ? await admin.from("subscription_invoices").select("id, invoice_number").in("id", invoiceIds)
        : { data: [] as { id: string; invoice_number: string }[] | null };
    const numberById = new Map<string, string>();
    for (const inv of (invoices ?? []) as { id: string; invoice_number: string }[]) {
      numberById.set(inv.id, inv.invoice_number);
    }
    return ok(
      rows.map((r) => ({
        paymentId: r.id as string,
        subscriptionId: r.subscription_id as string,
        workspaceId: r.workspace_id as string,
        invoiceNumber: numberById.get(r.invoice_id as string) ?? "",
        amount: r.amount as number,
        bankReferenceNote: (r.bank_reference_note as string | null) ?? null,
        proofStoragePath: (r.proof_storage_path as string | null) ?? null,
        createdAt: r.created_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getPaymentDetailForOperator(
  paymentId: string,
): Promise<
  ActionResult<{
    paymentId: string;
    subscriptionId: string;
    workspaceId: string;
    invoiceId: string;
    invoiceNumber: string;
    amount: number;
    verificationStatus: string;
    verifiedBy: string | null;
    approvedBy: string | null;
    bankReferenceNote: string | null;
    proofStoragePath: string | null;
    proofSignedUrl: string | null;
  }>
> {
  try {
    const { userId } = await requireOperator(["billing_verify", "billing_approve"]);
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, workspace_id, invoice_id, amount, verification_status, verified_by, approved_by, bank_reference_note, proof_storage_path")
      .eq("id", paymentId)
      .maybeSingle();
    if (!payment) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("invoice_number")
      .eq("id", payment.invoice_id as string)
      .maybeSingle();
    let proofSignedUrl: string | null = null;
    if (payment.proof_storage_path) {
      const { data } = await admin.storage
        .from("kadesa-payment-proofs")
        .createSignedUrl(payment.proof_storage_path as string, 900);
      proofSignedUrl = data?.signedUrl ?? null;
    }
    await writeAuditLog({
      workspaceId: payment.workspace_id as string,
      actorUserId: userId,
      action: "payment_proof_viewed",
      entityType: "subscription_payment",
      entityId: paymentId,
    });
    return ok({
      paymentId: payment.id as string,
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      invoiceId: payment.invoice_id as string,
      invoiceNumber: (invoice?.invoice_number as string | undefined) ?? "",
      amount: payment.amount as number,
      verificationStatus: payment.verification_status as string,
      verifiedBy: (payment.verified_by as string | null) ?? null,
      approvedBy: (payment.approved_by as string | null) ?? null,
      bankReferenceNote: (payment.bank_reference_note as string | null) ?? null,
      proofStoragePath: (payment.proof_storage_path as string | null) ?? null,
      proofSignedUrl,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function verifyManualPayment(
  input: z.infer<typeof verifyManualPaymentSchema>,
): Promise<ActionResult<{ verificationStatus: string }>> {
  const parsed = verifyManualPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const { userId } = await requireOperator("billing_verify");
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, workspace_id, invoice_id, verification_status")
      .eq("id", parsed.data.payment_id)
      .maybeSingle();
    if (!payment) throw new Error("NOT_FOUND");
    if ((payment.verification_status as string) !== "pending") {
      throw new Error("VALIDATION");
    }
    if (parsed.data.decision === "rejected" && !parsed.data.rejection_reason) {
      throw new Error("VALIDATION");
    }
    const patch =
      parsed.data.decision === "verified"
        ? {
            verification_status: "verified",
            verified_by: userId,
            verified_at: new Date().toISOString(),
            verification_notes: parsed.data.notes ?? null,
          }
        : {
            verification_status: "rejected",
            verified_by: userId,
            verified_at: new Date().toISOString(),
            rejection_reason: parsed.data.rejection_reason as string,
            verification_notes: parsed.data.notes ?? null,
          };
    const { error } = await admin
      .from("subscription_payments")
      .update(patch)
      .eq("id", parsed.data.payment_id);
    if (error) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      actorUserId: userId,
      action: parsed.data.decision === "verified" ? "payment_verified" : "payment_rejected",
      entityType: "subscription_payment",
      entityId: parsed.data.payment_id,
      metadata: { rejection_reason: parsed.data.rejection_reason ?? "" },
    });
    return ok({ verificationStatus: parsed.data.decision });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function approveManualPaymentActivation(
  input: z.infer<typeof approveManualPaymentActivationSchema>,
): Promise<ActionResult<{ subscriptionId: string; status: string }>> {
  const parsed = approveManualPaymentActivationSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const user = await requireUser();
    await requireAal2();
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, workspace_id, invoice_id, amount, verification_status, verified_by, approved_by")
      .eq("id", parsed.data.payment_id)
      .maybeSingle();
    if (!payment) throw new Error("NOT_FOUND");
    if ((payment.verification_status as string) !== "verified") {
      throw new Error("VALIDATION");
    }
    if ((payment.approved_by as string | null) !== null) {
      // Aktivasi kedua → CONFLICT (entitlement dibuat tepat sekali).
      throw new Error("CONFLICT");
    }
    if ((payment.verified_by as string | null) === user.id) {
      await writeSubscriptionAudit({
        subscriptionId: payment.subscription_id as string,
        workspaceId: payment.workspace_id as string,
        actorUserId: user.id,
        action: "dual_control_violation_attempt",
        entityType: "subscription_payment",
        entityId: parsed.data.payment_id,
      });
      throw new Error("DUAL_CONTROL_VIOLATION");
    }
    // Scope penyetuju menurut ambang Rp1.000.000 (G3-R08).
    const amount = payment.amount as number;
    const hasApprove = await hasPlatformScope(user.id, "billing_approve");
    const approverScope: PlatformScope = hasApprove ? "billing_approve" : "billing_verify";
    if (!approverScopeAllowed(amount, approverScope)) {
      throw new Error("FORBIDDEN");
    }
    if (!(await hasPlatformScope(user.id, approverScope))) {
      throw new Error("FORBIDDEN");
    }
    const { data: sub } = await admin
      .from("subscriptions")
      .select("id, status, duration_months, plan_id")
      .eq("id", payment.subscription_id as string)
      .maybeSingle();
    if (!sub) throw new Error("NOT_FOUND");
    if ((sub.status as string) !== "pending_payment") throw new Error("CONFLICT");
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("id, status")
      .eq("id", payment.invoice_id as string)
      .maybeSingle();
    if (!invoice || (invoice.status as string) !== "pending") {
      throw new Error("VALIDATION");
    }
    const now = new Date();
    const endsAt = contractEndsAt(now, sub.duration_months as number);
    await admin
      .from("subscription_payments")
      .update({ approved_by: user.id, approved_at: now.toISOString() })
      .eq("id", parsed.data.payment_id);
    await admin
      .from("subscription_invoices")
      .update({ status: "paid", paid_at: now.toISOString() })
      .eq("id", payment.invoice_id as string);
    await admin
      .from("subscriptions")
      .update({
        status: "active",
        contract_starts_at: now.toISOString(),
        contract_ends_at: endsAt.toISOString(),
      })
      .eq("id", payment.subscription_id as string);
    await admin.from("module_entitlements").upsert(
      {
        workspace_id: payment.workspace_id as string,
        module_key: "candidate",
        subscription_id: payment.subscription_id as string,
        status: "active",
        expires_at: endsAt.toISOString(),
      },
      { onConflict: "workspace_id,module_key" },
    );
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      actorUserId: user.id,
      action: "payment_approved",
      entityType: "subscription_payment",
      entityId: parsed.data.payment_id,
      metadata: { amount },
    });
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      actorUserId: user.id,
      action: "subscription_activated",
      entityType: "subscription",
      entityId: payment.subscription_id as string,
      metadata: { contract_ends_at: endsAt.toISOString() },
    });
    await writeSubscriptionEvent({
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      eventType: "subscription_activated",
      actorUserId: user.id,
    });
    await notifyBillingOwner({
      workspaceId: payment.workspace_id as string,
      type: "subscription_activated",
      title: "Langganan aktif",
      body: "Pembayaran Anda sudah dikonfirmasi — Modul Calon kini aktif.",
    });
    return ok({ subscriptionId: payment.subscription_id as string, status: "active" });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function rejectManualPayment(
  input: z.infer<typeof rejectManualPaymentSchema>,
): Promise<ActionResult<{ verificationStatus: string }>> {
  const parsed = rejectManualPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const user = await requireUser();
    await requireAal2();
    const canVerify = await hasPlatformScope(user.id, "billing_verify");
    const canApprove = await hasPlatformScope(user.id, "billing_approve");
    if (!canVerify && !canApprove) throw new Error("FORBIDDEN");
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, workspace_id, invoice_id, verification_status")
      .eq("id", parsed.data.payment_id)
      .maybeSingle();
    if (!payment) throw new Error("NOT_FOUND");
    if ((payment.verification_status as string) !== "pending") {
      throw new Error("VALIDATION");
    }
    const { error } = await admin
      .from("subscription_payments")
      .update({
        verification_status: "rejected",
        verified_by: user.id,
        verified_at: new Date().toISOString(),
        rejection_reason: parsed.data.rejection_reason,
        verification_notes: parsed.data.notes ?? null,
      })
      .eq("id", parsed.data.payment_id);
    if (error) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      actorUserId: user.id,
      action: "payment_rejected",
      entityType: "subscription_payment",
      entityId: parsed.data.payment_id,
      metadata: { rejection_reason: parsed.data.rejection_reason },
    });
    await notifyBillingOwner({
      workspaceId: payment.workspace_id as string,
      type: "payment_rejected",
      title: "Bukti pembayaran ditolak",
      body: `Alasan: ${parsed.data.rejection_reason}. Unggah ulang selama jendela bayar.`,
    });
    return ok({ verificationStatus: "rejected" });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function reconcileManualPayment(
  input: z.infer<typeof reconcileManualPaymentSchema>,
): Promise<ActionResult<{ paymentId: string; verificationStatus: string }>> {
  const parsed = reconcileManualPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const { userId } = await requireOperator("billing_verify");
    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("subscription_payments")
      .select("id, verification_status")
      .eq("idempotency_key", parsed.data.idempotency_key)
      .maybeSingle();
    if (existing) {
      return ok({
        paymentId: existing.id as string,
        verificationStatus: existing.verification_status as string,
      });
    }
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("id, subscription_id, workspace_id, amount, status")
      .eq("id", parsed.data.invoice_id)
      .maybeSingle();
    if (!invoice) throw new Error("NOT_FOUND");
    if ((invoice.status as string) !== "pending") throw new Error("VALIDATION");
    if ((invoice.amount as number) !== parsed.data.amount) throw new Error("VALIDATION");
    const { data, error } = await admin
      .from("subscription_payments")
      .insert({
        subscription_id: invoice.subscription_id as string,
        workspace_id: invoice.workspace_id as string,
        invoice_id: parsed.data.invoice_id,
        amount: parsed.data.amount,
        currency: "IDR",
        payment_method: "manual_transfer",
        verification_status: "verified",
        verified_by: userId,
        verified_at: new Date().toISOString(),
        bank_reference_note: parsed.data.bank_reference_note,
        recorded_by: userId,
        idempotency_key: parsed.data.idempotency_key,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: invoice.subscription_id as string,
      workspaceId: invoice.workspace_id as string,
      actorUserId: userId,
      action: "payment_reconciled",
      entityType: "subscription_payment",
      entityId: data.id as string,
      metadata: { invoice_id: parsed.data.invoice_id },
    });
    return ok({ paymentId: data.id as string, verificationStatus: "verified" });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * S-16: suspend langganan oleh operator (scope billing_approve + AAL2).
 * Fungsi ini diklaim laporan builder Gate 3 tetapi TIDAK ADA di repo -
 * kini benar-benar dibangun: subscription menjadi suspended + entitlement
 * suspended + audit + event + notifikasi Owner.
 */
export async function suspendSubscription(
  input: z.infer<typeof suspendSubscriptionSchema>,
): Promise<ActionResult<{ subscriptionId: string; status: string }>> {
  const parsed = suspendSubscriptionSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const { userId } = await requireOperator("billing_approve");
    const admin = createAdminClient();
    const { data: sub } = await admin
      .from("subscriptions")
      .select("id, workspace_id, status")
      .eq("id", parsed.data.subscription_id)
      .maybeSingle();
    if (!sub) throw new Error("NOT_FOUND");
    if ((sub.status as string) !== "active") throw new Error("VALIDATION");
    const { error } = await admin
      .from("subscriptions")
      .update({ status: "suspended" })
      .eq("id", parsed.data.subscription_id)
      .eq("status", "active");
    if (error) throw new Error("UNKNOWN");
    await admin
      .from("module_entitlements")
      .update({ status: "suspended" })
      .eq("subscription_id", parsed.data.subscription_id)
      .eq("status", "active");
    await writeSubscriptionAudit({
      subscriptionId: parsed.data.subscription_id,
      workspaceId: sub.workspace_id as string,
      actorUserId: userId,
      action: "subscription_suspended",
      entityType: "subscription",
      entityId: parsed.data.subscription_id,
      metadata: { reason: parsed.data.reason },
    });
    await writeSubscriptionEvent({
      subscriptionId: parsed.data.subscription_id,
      workspaceId: sub.workspace_id as string,
      eventType: "subscription_suspended",
      actorUserId: userId,
      metadata: { reason: parsed.data.reason },
    });
    await notifyBillingOwner({
      workspaceId: sub.workspace_id as string,
      type: "subscription_suspended",
      title: "Langganan dinonaktifkan",
      body: "Langganan Anda dinonaktifkan oleh operator. Hubungi operator untuk detail.",
    });
    return ok({ subscriptionId: parsed.data.subscription_id, status: "suspended" });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function publishPriceVersion(
  input: z.infer<typeof publishPriceVersionSchema>,
): Promise<ActionResult<{ versionId: string; versionNumber: number }>> {
  const parsed = publishPriceVersionSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const { userId } = await requireOperator("price_publish");
    const admin = createAdminClient();
    const { data: plan } = await admin
      .from("subscription_plans")
      .select("id")
      .eq("id", parsed.data.plan_id)
      .maybeSingle();
    if (!plan) throw new Error("NOT_FOUND");
    const { data: current } = await admin
      .from("subscription_price_versions")
      .select("version_number")
      .eq("plan_id", parsed.data.plan_id)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    const versionNumber = ((current?.version_number as number | undefined) ?? 0) + 1;
    // Versi lama tidak berubah (immutable) kecuali is_current=false.
    await admin
      .from("subscription_price_versions")
      .update({ is_current: false })
      .eq("plan_id", parsed.data.plan_id)
      .eq("is_current", true);
    const { data, error } = await admin
      .from("subscription_price_versions")
      .insert({
        plan_id: parsed.data.plan_id,
        version_number: versionNumber,
        total_amount: parsed.data.total_amount,
        installment_amount: parsed.data.installment_amount ?? null,
        installment_count: parsed.data.installment_count ?? 1,
        currency: "IDR",
        effective_from: parsed.data.effective_from ?? new Date().toISOString(),
        is_current: true,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("UNKNOWN");
    // S-12: audit platform-level (tabel platform_audit_logs 0009 S12) -
    // sebelumnya publish harga tanpa jejak audit sama sekali.
    await writePlatformAuditLog({
      actorUserId: userId,
      action: "price_published",
      entityType: "subscription_price_version",
      entityId: data.id as string,
      metadata: {
        plan_id: parsed.data.plan_id,
        version_number: versionNumber,
        total_amount: parsed.data.total_amount,
      },
    });
    return ok({ versionId: data.id as string, versionNumber });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function recordManualRefund(
  input: z.infer<typeof recordManualRefundSchema>,
): Promise<ActionResult<{ refundId: string; status: string }>> {
  const parsed = recordManualRefundSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const { userId } = await requireOperator("billing_approve");
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, workspace_id, invoice_id, amount")
      .eq("id", parsed.data.payment_id)
      .maybeSingle();
    if (!payment) throw new Error("NOT_FOUND");
    if (parsed.data.amount > (payment.amount as number)) {
      throw new Error("VALIDATION");
    }
    const { data: refund } = await admin
      .from("subscription_refunds")
      .select("id, status")
      .eq("payment_id", parsed.data.payment_id)
      .eq("status", "requested")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    let refundId: string;
    if (refund) {
      refundId = refund.id as string;
      await admin
        .from("subscription_refunds")
        .update({ status: "completed", decided_by: userId, decided_at: new Date().toISOString() })
        .eq("id", refundId);
    } else {
      const { data: created, error } = await admin
        .from("subscription_refunds")
        .insert({
          subscription_id: payment.subscription_id as string,
          workspace_id: payment.workspace_id as string,
          payment_id: parsed.data.payment_id,
          amount: parsed.data.amount,
          currency: "IDR",
          reason: parsed.data.reason,
          status: "completed",
          decided_by: userId,
          decided_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (error || !created) throw new Error("UNKNOWN");
      refundId = created.id as string;
    }
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("id, amount, status")
      .eq("id", payment.invoice_id as string)
      .maybeSingle();
    if (invoice && (invoice.status as string) === "paid") {
      await admin
        .from("subscription_invoices")
        .update({
          status: parsed.data.amount >= (invoice.amount as number) ? "refunded" : "partially_refunded",
        })
        .eq("id", payment.invoice_id as string);
    }
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId: payment.workspace_id as string,
      actorUserId: userId,
      action: "refund_recorded",
      entityType: "subscription_refund",
      entityId: refundId,
      metadata: { amount: parsed.data.amount },
    });
    return ok({ refundId, status: "completed" });
  } catch (error) {
    return failFromThrown(error);
  }
}
