"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireMembership, requireWorkspaceOwner } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import {
  cancelManualCheckoutSchema,
  completePaymentProofUploadSchema,
  createManualCheckoutSchema,
  createPaymentProofUploadUrlSchema,
  disableAutoRenewSchema,
  enableAutoRenewSchema,
  requestDataExportSchema,
  requestManualRefundSchema,
  requestManualRenewalSchema,
  type CancelManualCheckoutInput,
  type CompletePaymentProofUploadInput,
  type CreateManualCheckoutInput,
  type CreatePaymentProofUploadUrlInput,
  type DisableAutoRenewInput,
  type EnableAutoRenewInput,
  type RequestDataExportInput,
  type RequestManualRefundInput,
  type RequestManualRenewalInput,
} from "@/lib/validations/billing";
import {
  invoiceNumberFor,
  paymentWindowEndsAt,
} from "./manual";
import { isPaymentProofStoragePath, paymentProofStoragePath, verifyFileSignature } from "@/lib/storage/verify";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { writeSubscriptionAudit, writeSubscriptionEvent } from "@/lib/audit/write";
import { writeAuditLog } from "@/lib/audit/write";

/**
 * Billing customer — §5.8 arsitektur (modul billing, actions.ts).
 * Harga SELALU dari subscription_price_versions is_current=true (server
 * yang hitung; jumlah dari client diabaikan). Satu workspace hanya boleh
 * punya satu pending_payment aktif per modul. Kades (Governance) hanya
 * skema: createManualCheckout menolak module_type='village_governance'
 * (G3-R13). Consent tidak prechecked (UI) + server menolak tanpa consent.
 * Expiry TIDAK PERNAH menghapus data (G3-R21).
 */

const PAYMENT_PROOFS_BUCKET = "kadesa-payment-proofs";

/** Owner, atau anggota dengan billing_access eksplisit (T-3). */
async function requireBillingAccess(workspaceId: string) {
  const ctx = await requireMembership(workspaceId);
  const { data } = await ctx.supabase
    .from("memberships")
    .select("billing_access")
    .eq("workspace_id", workspaceId)
    .eq("user_id", ctx.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (ctx.role !== "owner" && !(data?.billing_access as boolean | undefined)) {
    throw new Error("FORBIDDEN");
  }
  return ctx;
}

interface PlanRow {
  id: string;
  moduleType: string;
  planCode: string;
  planName: string;
  durationMonths: number;
  billingFrequency: string;
  totalAmount: number;
  installmentAmount: number | null;
  installmentCount: number;
}

async function getPlanWithCurrentPrice(
  planId: string,
): Promise<PlanRow | null> {
  const supabase = await createClient();
  const { data: plan } = await supabase
    .from("subscription_plans")
    .select("id, module_type, plan_code, plan_name, duration_months, billing_frequency")
    .eq("id", planId)
    .eq("is_active", true)
    .maybeSingle();
  if (!plan) return null;
  const { data: price } = await supabase
    .from("subscription_price_versions")
    .select("total_amount, installment_amount, installment_count")
    .eq("plan_id", planId)
    .eq("is_current", true)
    .maybeSingle();
  if (!price) return null;
  return {
    id: plan.id as string,
    moduleType: plan.module_type as string,
    planCode: plan.plan_code as string,
    planName: plan.plan_name as string,
    durationMonths: plan.duration_months as number,
    billingFrequency: plan.billing_frequency as string,
    totalAmount: price.total_amount as number,
    installmentAmount: (price.installment_amount as number | null) ?? null,
    installmentCount: price.installment_count as number,
  };
}

/** Katalog harga — publik/anon boleh baca (harga TIDAK di dashboard operasional). */
export async function listSubscriptionPlans(): Promise<ActionResult<PlanRow[]>> {
  try {
    const supabase = await createClient();
    const { data: plans } = await supabase
      .from("subscription_plans")
      .select("id, module_type, plan_code, plan_name, duration_months, billing_frequency")
      .eq("is_active", true)
      .order("duration_months", { ascending: true });
    const { data: prices } = await supabase
      .from("subscription_price_versions")
      .select("plan_id, total_amount, installment_amount, installment_count")
      .eq("is_current", true);
    const priceByPlan = new Map<string, { total_amount: number; installment_amount: number | null; installment_count: number }>();
    for (const p of (prices ?? []) as { plan_id: string; total_amount: number; installment_amount: number | null; installment_count: number }[]) {
      priceByPlan.set(p.plan_id, p);
    }
    const rows: PlanRow[] = [];
    for (const plan of (plans ?? []) as Record<string, unknown>[]) {
      const price = priceByPlan.get(plan.id as string);
      if (!price) continue;
      rows.push({
        id: plan.id as string,
        moduleType: plan.module_type as string,
        planCode: plan.plan_code as string,
        planName: plan.plan_name as string,
        durationMonths: plan.duration_months as number,
        billingFrequency: plan.billing_frequency as string,
        totalAmount: price.total_amount,
        installmentAmount: price.installment_amount,
        installmentCount: price.installment_count,
      });
    }
    return ok(rows);
  } catch {
    return fail("UNKNOWN", ERROR_MESSAGES.UNKNOWN);
  }
}

interface CheckoutResult {
  subscriptionId: string;
  invoiceId: string;
  invoiceNumber: string;
  amountIdr: number;
  paymentWindowEndsAt: string;
  /** Baris payment placeholder (pending, tanpa bukti) — dibuat saat checkout. */
  paymentId: string;
  transferInstructions: { bankLabel: string; amount: number; invoiceNumber: string };
}

async function createCheckoutInternal(
  workspaceId: string,
  userId: string,
  input: {
    module_type: "candidate" | "village_governance";
    plan_id: string;
    accepted_terms_version: string;
    idempotency_key: string;
  },
): Promise<ActionResult<CheckoutResult>> {
  if (input.module_type === "village_governance") {
    // G3-R13: Kades hanya skema — belum bisa diaktifkan.
    return fail("VALIDATION", "Paket Kepala Desa tersedia pasca-MVP — belum bisa diaktifkan.");
  }
  const admin = createAdminClient();
  // Idempotency: key sama → kembalikan checkout yang sama (bukan duplikat).
  const { data: existingSub } = await admin
    .from("subscriptions")
    .select("id")
    .eq("idempotency_key", input.idempotency_key)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (existingSub) {
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("id, invoice_number, amount, payment_window_ends_at")
      .eq("subscription_id", existingSub.id as string)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (invoice) {
      const { data: existingPayment } = await admin
        .from("subscription_payments")
        .select("id")
        .eq("invoice_id", invoice.id as string)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      return ok({
        subscriptionId: existingSub.id as string,
        invoiceId: invoice.id as string,
        invoiceNumber: invoice.invoice_number as string,
        amountIdr: invoice.amount as number,
        paymentWindowEndsAt: (invoice.payment_window_ends_at as string | null) ?? "",
        paymentId: (existingPayment?.id as string | undefined) ?? "",
        transferInstructions: {
          bankLabel: process.env.MANUAL_BANK_ACCOUNT_LABEL ?? "Rekening operator — lihat halaman checkout",
          amount: invoice.amount as number,
          invoiceNumber: invoice.invoice_number as string,
        },
      });
    }
  }
  // Satu pending_payment aktif per modul.
  const { data: pending } = await admin
    .from("subscriptions")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("module_type", input.module_type)
    .eq("status", "pending_payment")
    .maybeSingle();
  if (pending) throw new Error("CONFLICT");

  const plan = await getPlanWithCurrentPrice(input.plan_id);
  if (!plan || plan.moduleType !== input.module_type) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION);
  }
  const now = new Date();
  const windowEndsAt = paymentWindowEndsAt(now);
  const { data: subscription, error: subError } = await admin
    .from("subscriptions")
    .insert({
      user_id: userId,
      workspace_id: workspaceId,
      module_type: input.module_type,
      plan_id: plan.id,
      plan_code_snapshot: plan.planCode,
      plan_name_snapshot: plan.planName,
      duration_months: plan.durationMonths,
      status: "pending_payment",
      billing_frequency: "upfront",
      contract_amount: plan.totalAmount,
      installment_count: 1,
      currency: "IDR",
      renewal_mode: "manual",
      auto_renew_enabled: false,
      terms_version: input.accepted_terms_version,
      idempotency_key: input.idempotency_key,
      payment_method: "manual_transfer",
      manual_payment_instructions_version: "v1.0",
    })
    .select("id")
    .single();
  if (subError || !subscription) throw new Error("UNKNOWN");
  const subscriptionId = subscription.id as string;

  // Nomor invoice KD-YYYYMM-XXXX (urutan bulan ini; coba ulang bila bentrok).
  let invoice: { id: string; invoice_number: string } | null = null;
  const { count } = await admin
    .from("subscription_invoices")
    .select("id", { count: "exact", head: true })
    .like("invoice_number", `KD-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}-%`);
  const sequence = (count ?? 0) + 1;
  for (let attempt = 0; attempt < 5 && !invoice; attempt += 1) {
    const invoiceNumber = invoiceNumberFor(now, sequence + attempt);
    const { data, error } = await admin
      .from("subscription_invoices")
      .insert({
        subscription_id: subscriptionId,
        workspace_id: workspaceId,
        invoice_number: invoiceNumber,
        amount: plan.totalAmount,
        currency: "IDR",
        status: "pending",
        due_at: windowEndsAt.toISOString(),
        payment_window_ends_at: windowEndsAt.toISOString(),
        period_starts_at: null,
        period_ends_at: null,
      })
      .select("id, invoice_number")
      .single();
    if (!error && data) invoice = data as { id: string; invoice_number: string };
  }
  if (!invoice) throw new Error("UNKNOWN");
  // Baris payment placeholder (pending, tanpa bukti) — dibuat saat
  // checkout supaya createPaymentProofUploadUrl punya payment_id yang
  // stabil; completePaymentProofUpload melengkapinya dengan bukti.
  // Bila baris ini hilang, complete membuatnya lagi (kontrak §5.8).
  const { data: paymentRow } = await admin
    .from("subscription_payments")
    .insert({
      subscription_id: subscriptionId,
      workspace_id: workspaceId,
      invoice_id: invoice.id,
      amount: plan.totalAmount,
      currency: "IDR",
      payment_method: "manual_transfer",
      verification_status: "pending",
      recorded_by: userId,
      idempotency_key: crypto.randomUUID(),
    })
    .select("id")
    .single();
  await writeSubscriptionAudit({
    subscriptionId,
    workspaceId,
    actorUserId: userId,
    action: "checkout_created",
    entityType: "subscription",
    entityId: subscriptionId,
    metadata: { plan_code: plan.planCode, amount: plan.totalAmount, invoice_number: invoice.invoice_number },
  });
  await writeSubscriptionEvent({
    subscriptionId,
    workspaceId,
    eventType: "checkout_created",
    actorUserId: userId,
    metadata: { invoice_number: invoice.invoice_number },
  });
  return ok({
    subscriptionId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_number,
    amountIdr: plan.totalAmount,
    paymentWindowEndsAt: windowEndsAt.toISOString(),
    paymentId: (paymentRow?.id as string | undefined) ?? "",
    transferInstructions: {
      bankLabel: process.env.MANUAL_BANK_ACCOUNT_LABEL ?? "Rekening operator — lihat halaman checkout",
      amount: plan.totalAmount,
      invoiceNumber: invoice.invoice_number,
    },
  });
}

export async function createManualCheckout(
  workspaceId: string,
  input: CreateManualCheckoutInput,
): Promise<ActionResult<CheckoutResult>> {
  const parsed = createManualCheckoutSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    // Pembayaran = Owner (bukan Admin). Setup-allowlist: billing = jalur aktivasi.
    const ctx = await requireWorkspaceOwner(workspaceId);
    const rl = await checkRateLimit(
      `billing:${workspaceId}`,
      RATE_LIMITS.billingManual.limit,
      RATE_LIMITS.billingManual.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    return await createCheckoutInternal(workspaceId, ctx.user.id, {
      module_type: parsed.data.module_type,
      plan_id: parsed.data.plan_id,
      accepted_terms_version: parsed.data.accepted_terms_version,
      idempotency_key: parsed.data.idempotency_key,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function cancelManualCheckout(
  workspaceId: string,
  input: CancelManualCheckoutInput,
): Promise<ActionResult<{ cancelled: boolean }>> {
  const parsed = cancelManualCheckoutSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { data: sub } = await admin
      .from("subscriptions")
      .select("id, status")
      .eq("id", parsed.data.subscription_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!sub) throw new Error("NOT_FOUND");
    if ((sub.status as string) !== "pending_payment") throw new Error("VALIDATION");
    await admin
      .from("subscription_invoices")
      .update({ status: "void", void_reason: "cancelled_by_customer" })
      .eq("subscription_id", parsed.data.subscription_id)
      .eq("status", "pending");
    await admin
      .from("subscriptions")
      .update({ status: "cancelled" })
      .eq("id", parsed.data.subscription_id);
    await writeSubscriptionAudit({
      subscriptionId: parsed.data.subscription_id,
      workspaceId,
      actorUserId: ctx.user.id,
      action: "checkout_cancelled",
      entityType: "subscription",
      entityId: parsed.data.subscription_id,
    });
    return ok({ cancelled: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getMySubscriptions(
  workspaceId: string,
): Promise<
  ActionResult<
    { id: string; moduleType: string; planName: string; status: string; contractEndsAt: string | null; amountIdr: number }[]
  >
> {
  try {
    const ctx = await requireBillingAccess(workspaceId);
    const { data } = await ctx.supabase
      .from("subscriptions")
      .select("id, module_type, plan_name_snapshot, status, contract_ends_at, contract_amount")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        moduleType: r.module_type as string,
        planName: r.plan_name_snapshot as string,
        status: r.status as string,
        contractEndsAt: (r.contract_ends_at as string | null) ?? null,
        amountIdr: r.contract_amount as number,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getSubscriptionDetails(
  workspaceId: string,
  subscriptionId: string,
): Promise<
  ActionResult<{
    subscription: { id: string; status: string; planName: string; contractStartsAt: string | null; contractEndsAt: string | null; amountIdr: number };
    invoices: { id: string; invoiceNumber: string; amount: number; status: string; paymentWindowEndsAt: string | null }[];
    payments: { id: string; amount: number; verificationStatus: string; createdAt: string }[];
  }>
> {
  try {
    const ctx = await requireBillingAccess(workspaceId);
    const { data: sub } = await ctx.supabase
      .from("subscriptions")
      .select("id, status, plan_name_snapshot, contract_starts_at, contract_ends_at, contract_amount")
      .eq("id", subscriptionId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!sub) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    const [invoices, payments] = await Promise.all([
      ctx.supabase.from("subscription_invoices").select("id, invoice_number, amount, status, payment_window_ends_at").eq("subscription_id", subscriptionId).order("created_at", { ascending: false }),
      ctx.supabase.from("subscription_payments").select("id, amount, verification_status, created_at").eq("subscription_id", subscriptionId).order("created_at", { ascending: false }),
    ]);
    return ok({
      subscription: {
        id: sub.id as string,
        status: sub.status as string,
        planName: sub.plan_name_snapshot as string,
        contractStartsAt: (sub.contract_starts_at as string | null) ?? null,
        contractEndsAt: (sub.contract_ends_at as string | null) ?? null,
        amountIdr: sub.contract_amount as number,
      },
      invoices: ((invoices.data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: r.id as string,
        invoiceNumber: r.invoice_number as string,
        amount: r.amount as number,
        status: r.status as string,
        paymentWindowEndsAt: (r.payment_window_ends_at as string | null) ?? null,
      })),
      payments: ((payments.data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: r.id as string,
        amount: r.amount as number,
        verificationStatus: r.verification_status as string,
        createdAt: r.created_at as string,
      })),
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function listInvoices(
  workspaceId: string,
  subscriptionId: string,
): Promise<
  ActionResult<{ id: string; invoiceNumber: string; amount: number; status: string }[]>
> {
  try {
    const ctx = await requireBillingAccess(workspaceId);
    const { data } = await ctx.supabase
      .from("subscription_invoices")
      .select("id, invoice_number, amount, status")
      .eq("subscription_id", subscriptionId)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    return ok(
      (data ?? []).map((r) => ({
        id: r.id as string,
        invoiceNumber: r.invoice_number as string,
        amount: r.amount as number,
        status: r.status as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getInstallmentSchedule(
  workspaceId: string,
  subscriptionId: string,
): Promise<
  ActionResult<{ installmentNumber: number; amount: number; status: string; dueAt: string }[]>
> {
  try {
    const ctx = await requireBillingAccess(workspaceId);
    const { data } = await ctx.supabase
      .from("subscription_installments")
      .select("installment_number, amount, status, due_at")
      .eq("subscription_id", subscriptionId)
      .eq("workspace_id", workspaceId)
      .order("installment_number", { ascending: true });
    return ok(
      (data ?? []).map((r) => ({
        installmentNumber: r.installment_number as number,
        amount: r.amount as number,
        status: r.status as string,
        dueAt: r.due_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function createPaymentProofUploadUrl(
  workspaceId: string,
  input: CreatePaymentProofUploadUrlInput,
): Promise<
  ActionResult<{ storagePath: string; signedUploadUrl: string; expiresAt: string; paymentId: string }>
> {
  const parsed = createPaymentProofUploadUrlSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, invoice_id, verification_status")
      .eq("id", parsed.data.payment_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    // Baris payment dibuat saat checkout (placeholder pending).
    if (!payment) throw new Error("NOT_FOUND");
    // S-07: bukti yang sudah verified TIDAK boleh diunggah ulang diam-diam
    // (sebelumnya complete() mengembalikannya ke pending tanpa jejak).
    if ((payment.verification_status as string) === "verified") {
      throw new Error("VALIDATION");
    }
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("id, status, payment_window_ends_at")
      .eq("id", payment.invoice_id as string)
      .maybeSingle();
    if (!invoice || (invoice.status as string) !== "pending") {
      throw new Error("VALIDATION");
    }
    const windowEnds = invoice.payment_window_ends_at as string | null;
    if (windowEnds && new Date(windowEnds).getTime() <= Date.now()) {
      throw new Error("PAYMENT_WINDOW_EXPIRED");
    }
    const rl = await checkRateLimit(
      `billing:${workspaceId}`,
      RATE_LIMITS.billingManual.limit,
      RATE_LIMITS.billingManual.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const storagePath = paymentProofStoragePath(
      workspaceId,
      payment.subscription_id as string,
      parsed.data.payment_id,
      parsed.data.file_name,
    );
    const { data, error } = await admin.storage
      .from(PAYMENT_PROOFS_BUCKET)
      .createSignedUploadUrl(storagePath);
    if (error || !data) throw new Error("UNKNOWN");
    // S-07: catat waktu penerbitan URL — complete() menegakkan jendela
    // 15 menit dari stempel ini (kolom 0009 §12).
    await admin
      .from("subscription_payments")
      .update({ proof_upload_requested_at: new Date().toISOString() })
      .eq("id", parsed.data.payment_id);
    return ok({
      storagePath,
      signedUploadUrl: data.signedUrl,
      expiresAt: new Date(Date.now() + 900 * 1000).toISOString(),
      paymentId: parsed.data.payment_id,
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function completePaymentProofUpload(
  workspaceId: string,
  input: CompletePaymentProofUploadInput,
): Promise<ActionResult<{ paymentId: string; verificationStatus: string }>> {
  const parsed = completePaymentProofUploadSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, invoice_id, amount, verification_status, proof_storage_path, proof_upload_requested_at")
      .eq("id", parsed.data.payment_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!payment) throw new Error("NOT_FOUND");
    // S-07: bukti verified tidak boleh diganti lewat jalur ini.
    if ((payment.verification_status as string) === "verified") {
      throw new Error("VALIDATION");
    }
    // S-07: storage_path dari client HARUS tepat di bawah prefix kanonik
    // <workspace>/<subscription>/<payment>/ — tolak path lintas tenant.
    if (
      !isPaymentProofStoragePath(
        workspaceId,
        payment.subscription_id as string,
        parsed.data.payment_id,
        parsed.data.storage_path,
      )
    ) {
      throw new Error("VALIDATION");
    }
    // S-07: jendela upload 15 menit sejak URL diterbitkan (bukan klaim
    // kosmetik `expiresAt` semata). Tanpa stempel penerbitan → tolak.
    const requestedAt = payment.proof_upload_requested_at as string | null;
    if (
      !requestedAt ||
      (Date.now() - new Date(requestedAt).getTime()) / 1000 > 900
    ) {
      await admin.storage.from(PAYMENT_PROOFS_BUCKET).remove([parsed.data.storage_path]);
      throw new Error("VALIDATION");
    }
    const { data: invoice } = await admin
      .from("subscription_invoices")
      .select("id, status, payment_window_ends_at")
      .eq("id", payment.invoice_id as string)
      .maybeSingle();
    if (!invoice || (invoice.status as string) !== "pending") {
      throw new Error("VALIDATION");
    }
    const windowEnds = invoice.payment_window_ends_at as string | null;
    if (windowEnds && new Date(windowEnds).getTime() <= Date.now()) {
      throw new Error("PAYMENT_WINDOW_EXPIRED");
    }
    const { data: blob, error: downloadError } = await admin.storage
      .from(PAYMENT_PROOFS_BUCKET)
      .download(parsed.data.storage_path);
    // S-14: cabang gagal download pun menghapus objek (sebelumnya objek
    // yatim tertinggal di bucket tanpa metadata).
    if (downloadError || !blob) {
      await admin.storage.from(PAYMENT_PROOFS_BUCKET).remove([parsed.data.storage_path]);
      throw new Error("VALIDATION");
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length !== parsed.data.size_bytes) {
      await admin.storage.from(PAYMENT_PROOFS_BUCKET).remove([parsed.data.storage_path]);
      throw new Error("VALIDATION");
    }
    // MIME dari path tidak tersimpan di payment — verifikasi signature
    // generik: terima bila cocok salah satu allowlist bukti bayar.
    const looksLikeProof =
      verifyFileSignature(bytes, "application/pdf") ||
      verifyFileSignature(bytes, "image/png") ||
      verifyFileSignature(bytes, "image/jpeg") ||
      verifyFileSignature(bytes, "image/webp");
    if (!looksLikeProof) {
      await admin.storage.from(PAYMENT_PROOFS_BUCKET).remove([parsed.data.storage_path]);
      throw new Error("VALIDATION");
    }
    const previousProof = payment.proof_storage_path as string | null;
    const { error } = await admin
      .from("subscription_payments")
      .update({
        proof_storage_path: parsed.data.storage_path,
        proof_uploaded_at: new Date().toISOString(),
        bank_reference_note: parsed.data.bank_reference_note ?? null,
        verification_status: "pending",
        recorded_by: ctx.user.id,
      })
      .eq("id", parsed.data.payment_id);
    if (error) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId,
      actorUserId: ctx.user.id,
      // S-07: penggantian bukti atas payment pending/rejected diaudit
      // eksplisit supaya antrean verifikasi tidak dikacaukan diam-diam.
      action:
        previousProof && previousProof !== parsed.data.storage_path
          ? "payment_proof_replaced"
          : "payment_proof_submitted",
      entityType: "subscription_payment",
      entityId: parsed.data.payment_id,
      metadata: { invoice_id: payment.invoice_id as string },
    });
    return ok({ paymentId: parsed.data.payment_id, verificationStatus: "pending" });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function requestManualRenewal(
  workspaceId: string,
  input: RequestManualRenewalInput,
): Promise<ActionResult<CheckoutResult>> {
  const parsed = requestManualRenewalSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { data: oldSub } = await admin
      .from("subscriptions")
      .select("id, status")
      .eq("id", parsed.data.subscription_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!oldSub) throw new Error("NOT_FOUND");
    if (!["active", "expired"].includes(oldSub.status as string)) {
      throw new Error("VALIDATION");
    }
    const result = await createCheckoutInternal(workspaceId, ctx.user.id, {
      module_type: "candidate",
      plan_id: parsed.data.plan_id,
      accepted_terms_version: parsed.data.accepted_terms_version,
      idempotency_key: parsed.data.idempotency_key,
    });
    if (result.ok) {
      await writeSubscriptionAudit({
        subscriptionId: result.data.subscriptionId,
        workspaceId,
        actorUserId: ctx.user.id,
        action: "renewal_requested",
        entityType: "subscription",
        entityId: result.data.subscriptionId,
        metadata: { previous_subscription_id: parsed.data.subscription_id },
      });
    }
    return result;
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function requestManualRefund(
  workspaceId: string,
  input: RequestManualRefundInput,
): Promise<ActionResult<{ refundId: string; status: string }>> {
  const parsed = requestManualRefundSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { data: payment } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, amount, verification_status")
      .eq("id", parsed.data.payment_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!payment) throw new Error("NOT_FOUND");
    if ((payment.verification_status as string) !== "verified") {
      throw new Error("VALIDATION");
    }
    if (parsed.data.amount > (payment.amount as number)) {
      throw new Error("VALIDATION");
    }
    const { data, error } = await admin
      .from("subscription_refunds")
      .insert({
        subscription_id: payment.subscription_id as string,
        workspace_id: workspaceId,
        payment_id: parsed.data.payment_id,
        amount: parsed.data.amount,
        currency: "IDR",
        reason: parsed.data.reason,
        status: "requested",
        requested_by: ctx.user.id,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: payment.subscription_id as string,
      workspaceId,
      actorUserId: ctx.user.id,
      action: "refund_requested",
      entityType: "subscription_refund",
      entityId: data.id as string,
      metadata: { amount: parsed.data.amount },
    });
    return ok({ refundId: data.id as string, status: "requested" });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function enableAutoRenew(
  workspaceId: string,
  input: EnableAutoRenewInput,
): Promise<ActionResult<{ consented: boolean }>> {
  const parsed = enableAutoRenewSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { data: sub } = await admin
      .from("subscriptions")
      .select("id, module_type")
      .eq("id", parsed.data.subscription_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!sub) throw new Error("NOT_FOUND");
    // Candidate tidak memiliki auto-renew (CHECK 0004).
    if ((sub.module_type as string) === "candidate") {
      throw new Error("VALIDATION");
    }
    const { error } = await admin.from("subscription_renewal_consents").insert({
      subscription_id: parsed.data.subscription_id,
      workspace_id: workspaceId,
      actor_user_id: ctx.user.id,
      terms_version: parsed.data.terms_version,
      renewal_amount: parsed.data.renewal_amount,
      currency: "IDR",
    });
    if (error) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: parsed.data.subscription_id,
      workspaceId,
      actorUserId: ctx.user.id,
      action: "auto_renew_consented",
      entityType: "subscription",
      entityId: parsed.data.subscription_id,
    });
    return ok({ consented: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function disableAutoRenew(
  workspaceId: string,
  input: DisableAutoRenewInput,
): Promise<ActionResult<{ revoked: boolean }>> {
  const parsed = disableAutoRenewSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const admin = createAdminClient();
    const { error } = await admin
      .from("subscription_renewal_consents")
      .update({ revoked_at: new Date().toISOString() })
      .eq("subscription_id", parsed.data.subscription_id)
      .eq("workspace_id", workspaceId)
      .is("revoked_at", null);
    if (error) throw new Error("UNKNOWN");
    await writeSubscriptionAudit({
      subscriptionId: parsed.data.subscription_id,
      workspaceId,
      actorUserId: ctx.user.id,
      action: "auto_renew_revoked",
      entityType: "subscription",
      entityId: parsed.data.subscription_id,
    });
    return ok({ revoked: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

/**
 * Minta export arsip data (Owner; langganan apa pun termasuk expired/
 * suspended — arsip diizinkan). Gate 3: export diproses sebagai pekerjaan
 * manual/terjadwal; aksi ini mencatat permintaan + audit (file CSV yang
 * sama dengan S16 dibuat lewat exportOperationalReport).
 */
export async function requestDataExport(
  workspaceId: string,
  input: RequestDataExportInput,
): Promise<ActionResult<{ requestId: string; status: string }>> {
  const parsed = requestDataExportSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWorkspaceOwner(workspaceId);
    const requestId = crypto.randomUUID();
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "data_export_requested",
      entityType: "workspace",
      entityId: workspaceId,
      metadata: { request_id: requestId, scope: parsed.data.scope, format: parsed.data.format },
    });
    return ok({ requestId, status: "queued" });
  } catch (error) {
    return failFromThrown(error);
  }
}
