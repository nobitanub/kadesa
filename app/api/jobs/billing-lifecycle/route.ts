import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { notifyBillingOwner } from "@/lib/notifications/notify";
import { reminderKindForDaysLeft } from "@/modules/billing/manual";

/**
 * POST /api/jobs/billing-lifecycle — job terjadwal (Gate 6 penjadwalan;
 * di sini Route Handler + Bearer CRON_SECRET).
 * - Faktur pending melewati jendela 72 jam → void (bukan hapus) +
 *   subscription → cancelled.
 * - Langganan aktif melewati contract_ends_at → subscription `expired` +
 *   entitlement `expired` (data TIDAK pernah dihapus karena expiry).
 * - Pengingat 30/14/7 hari sebelum berakhir (idempotent via
 *   `subscription_events` event_type=reminder_sent + metadata.kind).
 * - Cicilan langganan (subscription_installments, 0004) melewati due_at +
 *   grace 7 hari → overdue.
 * - TIDAK ADA penagihan/pembebanan di sini — billing manual (G1-R04).
 *
 * F-30 (perbaikan Gate 3 putaran ke-2): langkah 4 SEBELUMNYA membaca tabel
 * `governance_installments` yang TIDAK ADA di migrasi mana pun — dengan
 * fail-hard S-01, setiap eksekusi job berakhir 500 setelah langkah 1–3
 * bermutasi. Satu-satunya tabel cicilan adalah `subscription_installments`
 * (0004:164 — kolom `status` + `due_at` cocok dengan bentuk query langkah
 * 4, dan dipakai juga `getInstallmentSchedule`). Sekarang langkah 4 membaca
 * tabel yang benar.
 *
 * S-01 (perbaikan Gate 3): langkah expiry + pengingat SEBELUMNYA membaca
 * tabel `subscription_contracts` yang TIDAK ADA di migrasi mana pun dan
 * tidak pernah ditulis kode mana pun — job lapor sukses padahal jalur itu
 * mati. Sekarang keduanya membaca `subscriptions` (0004 — sumber kebenaran
 * kontrak: `status='active'` + `contract_ends_at`, ditulis
 * `approveManualPaymentActivation` saat aktivasi). Tidak ada tabel kontrak
 * baru: `subscriptions` SUDAH adalah kontrak langganan.
 * S-01 juga: query job yang error kini GAGAL-KERAS (500 + log), bukan
 * diam-diam mengembalikan counts 0. Idempotensi pengingat diperbaiki:
 * sebelumnya `subscription_events` hanya di-select `id` sehingga
 * `metadata.kind` tidak pernah terbaca dan pengingat bisa terkirim ganda.
 */

function unauthorized(): NextResponse {
  return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
}

function bearerMatches(request: Request): boolean {
  const secret = env.cronSecret();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) {
    diff |= secret.charCodeAt(i) ^ token.charCodeAt(i);
  }
  return diff === 0;
}

/** Gagal-keras job bila query SELECT utama error (S-01). */
function jobFailed(step: string, message: string): NextResponse {
  console.error(`billing-lifecycle gagal step=${step} error=${message}`);
  return NextResponse.json(
    { error: "JOB_FAILED", step },
    { status: 500 },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!bearerMatches(request)) return unauthorized();
  const admin = createAdminClient();
  const now = new Date();
  const counts = {
    invoices_voided: 0,
    subscriptions_cancelled: 0,
    contracts_expired: 0,
    reminders_sent: 0,
    installments_overdue: 0,
  };

  // 1) Faktur pending melewati jendela 72 jam → void + subscription cancelled.
  const { data: expiredInvoices, error: invError } = await admin
    .from("subscription_invoices")
    .select("id, subscription_id, workspace_id")
    .eq("status", "pending")
    .lt("payment_window_ends_at", now.toISOString())
    .limit(200);
  if (invError) return jobFailed("void_invoices", invError.message);
  for (const inv of expiredInvoices ?? []) {
    const { error } = await admin
      .from("subscription_invoices")
      .update({ status: "void" })
      .eq("id", inv.id)
      .eq("status", "pending");
    if (error) continue;
    counts.invoices_voided += 1;
    const { error: subError } = await admin
      .from("subscriptions")
      .update({ status: "cancelled" })
      .eq("id", inv.subscription_id)
      .eq("status", "pending_payment");
    if (!subError) counts.subscriptions_cancelled += 1;
    await admin.from("subscription_events").insert({
      subscription_id: inv.subscription_id,
      workspace_id: inv.workspace_id,
      // F-35: faktur di-void karena jendela bayar habis BUKAN langganan
      // kedaluwarsa — event/notifikasi memakai nama sendiri
      // (`payment_window_expired`), bukan `subscription_expired` yang
      // dipakai langkah 2 untuk kontrak yang benar-benar berakhir.
      event_type: "payment_window_expired",
      actor_user_id: null,
      metadata: { invoice_id: inv.id },
    });
    await notifyBillingOwner({
      workspaceId: inv.workspace_id as string,
      type: "payment_window_expired",
      title: "Jendela pembayaran habis",
      body: "Faktur melewati batas 72 jam dan dibatalkan. Buat checkout baru untuk mengaktifkan langganan.",
    });
  }

  // 2) Langganan aktif melewati contract_ends_at → expired (S-01: baca
  // `subscriptions`, bukan tabel hantu `subscription_contracts`).
  const { data: expiredSubs, error: expError } = await admin
    .from("subscriptions")
    .select("id, workspace_id")
    .eq("status", "active")
    .lt("contract_ends_at", now.toISOString())
    .limit(200);
  if (expError) return jobFailed("expire_subscriptions", expError.message);
  for (const sub of expiredSubs ?? []) {
    const { error } = await admin
      .from("subscriptions")
      .update({ status: "expired" })
      .eq("id", sub.id)
      .eq("status", "active");
    if (error) continue;
    counts.contracts_expired += 1;
    await admin
      .from("module_entitlements")
      .update({ status: "expired" })
      .eq("subscription_id", sub.id)
      .eq("status", "active");
    await admin.from("subscription_events").insert({
      subscription_id: sub.id,
      workspace_id: sub.workspace_id,
      event_type: "contract_expired",
      actor_user_id: null,
      metadata: {},
    });
    await notifyBillingOwner({
      workspaceId: sub.workspace_id as string,
      type: "subscription_expired",
      title: "Langganan berakhir",
      body: "Masa langganan Anda telah berakhir. Perpanjang untuk mengaktifkan kembali Modul Calon.",
    });
  }

  // 3) Pengingat 30/14/7 hari sebelum kontrak berakhir (idempotent).
  const { data: activeSubs, error: actError } = await admin
    .from("subscriptions")
    .select("id, workspace_id, contract_ends_at")
    .eq("status", "active")
    .gt("contract_ends_at", now.toISOString())
    .limit(200);
  if (actError) return jobFailed("reminders", actError.message);
  for (const sub of activeSubs ?? []) {
    const endsAt = new Date(sub.contract_ends_at as string);
    const daysLeft = Math.ceil((endsAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
    const kind = reminderKindForDaysLeft(daysLeft);
    if (!kind) continue;
    const { data: existing, error: evError } = await admin
      .from("subscription_events")
      .select("id, metadata")
      .eq("subscription_id", sub.id)
      .eq("event_type", "reminder_sent")
      .limit(50);
    if (evError) return jobFailed("reminders", evError.message);
    const already = (existing ?? []).some(
      (e) =>
        ((e as unknown as Record<string, unknown>).metadata as Record<string, unknown> | null)?.kind ===
        `expires_in_${kind}d`,
    );
    if (already) continue;
    await admin.from("subscription_events").insert({
      subscription_id: sub.id,
      workspace_id: sub.workspace_id,
      event_type: "reminder_sent",
      actor_user_id: null,
      metadata: { kind: `expires_in_${kind}d` },
    });
    await notifyBillingOwner({
      workspaceId: sub.workspace_id as string,
      type: "subscription_reminder",
      title: "Langganan segera berakhir",
      body: `Kontrak berakhir dalam ${kind} hari. Perpanjang sebelum tanggal berakhir.`,
    });
    counts.reminders_sent += 1;
  }

  // 4) Cicilan langganan melewati due_at + grace 7 hari → overdue
  // (F-30: baca `subscription_installments` (0004), bukan tabel hantu
  // `governance_installments` yang tidak ada di migrasi mana pun).
  const graceCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: dueInstallments, error: instError } = await admin
    .from("subscription_installments")
    .select("id")
    .eq("status", "pending")
    .lt("due_at", graceCutoff)
    .limit(200);
  if (instError) return jobFailed("installments", instError.message);
  for (const inst of dueInstallments ?? []) {
    const { error } = await admin
      .from("subscription_installments")
      .update({ status: "overdue" })
      .eq("id", inst.id)
      .eq("status", "pending");
    if (!error) counts.installments_overdue += 1;
  }

  return NextResponse.json({ processed: counts });
}
