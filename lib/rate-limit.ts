import { createHash } from "node:crypto";

/**
 * Rate limit fixed-window atas `rate_limit_counters` (G3-R17).
 * Kunci memakai hash SHA-256 IP/email (bukan nilai mentah) — metadata
 * allowlist (backend §1.6). Nilai limit dari backend §1.6 (nilai kerja).
 */

export const RATE_LIMITS = {
  signIn: { limit: 5, windowSeconds: 15 * 60 },
  signUp: { limit: 5, windowSeconds: 60 * 60 },
  /** Backstop global pendaftaran: 50/jam seluruh aplikasi (S-08). */
  signUpGlobal: { limit: 50, windowSeconds: 60 * 60 },
  requestPasswordReset: { limit: 3, windowSeconds: 60 * 60 },
  resendVerificationEmail: { limit: 1, windowSeconds: 60 },
  createMemberAccount: { limit: 10, windowSeconds: 60 * 60 },
  resetMemberPassword: { limit: 10, windowSeconds: 60 * 60 },
  createDocumentUploadUrl: { limit: 20, windowSeconds: 60 * 60 },
  syncPush: { limit: 60, windowSeconds: 60 },
  syncPull: { limit: 60, windowSeconds: 60 },
  billingManual: { limit: 10, windowSeconds: 60 * 60 },
  health: { limit: 60, windowSeconds: 60 },
  /** Cabut sesi sendiri (S-10): 5/jam per pengguna. */
  revokeSessions: { limit: 5, windowSeconds: 60 * 60 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export function hashRateLimitValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Hash IP pemanggil (S-08) — dari `x-forwarded-for` / `x-real-ip`.
 * Hanya hash yang dipakai sebagai kunci; IP mentah tidak pernah disimpan.
 * Di luar konteks request (mis. tes unit) mengembalikan hash "unknown".
 */
export async function hashClientIp(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    const raw =
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      h.get("x-real-ip")?.trim() ??
      "unknown";
    return hashRateLimitValue(raw || "unknown");
  } catch {
    return hashRateLimitValue("unknown");
  }
}

/** Logika murni fixed-window (diuji unit, tanpa DB). */
export function fixedWindowDecision(input: {
  count: number | null;
  windowStart: string | null;
  limit: number;
  windowSeconds: number;
  now?: Date;
}): { allowed: boolean; retryAfterSeconds: number; windowExpired: boolean } {
  const now = input.now ?? new Date();
  const windowStart = input.windowStart ? new Date(input.windowStart) : null;
  const windowExpired =
    windowStart === null ||
    now.getTime() - windowStart.getTime() >= input.windowSeconds * 1000;
  if (windowExpired || (input.count ?? 0) < input.limit) {
    return { allowed: true, retryAfterSeconds: 0, windowExpired };
  }
  const elapsedSeconds = Math.floor(
    (now.getTime() - (windowStart as Date).getTime()) / 1000,
  );
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, input.windowSeconds - elapsedSeconds),
    windowExpired: false,
  };
}

/**
 * Cek + catat satu percobaan rate limit (admin client — tabel server-only).
 * F-32 (perbaikan Gate 3 putaran ke-2): komentar lama di sini mengklaim
 * jalur tulis memakai `failClosed: true` — itu TIDAK BENAR. Yang
 * fail-closed hanyalah `/api/health` (satu-satunya pemanggil yang
 * mengoper `{ failClosed: true }`). Jalur tulis (anggota, billing,
 * sync, upload) saat ini masih fail-open + log (`rate_limit_fail_open`):
 * bila DB tidak bisa menjawab, aksi tetap jalan daripada mati total.
 * Fail-closed penuh untuk jalur tulis diputuskan di Gate 4 (tambah
 * `{ failClosed: true }` di pemanggil tulis) — jangan dikira sudah selesai
 * hanya karena opsi ini ada.
 * S-08: gagal-terbuka HANYA untuk jalur auth yang tidak boleh mati total
 * (login/sign-up/reset — `failClosed: false`, default) dan kegagalan itu
 * WAJIB terlihat di log server (`rate_limit_fail_open`).
 * Rate limit adalah pertahanan, bukan satu-satunya — Supabase Auth juga
 * menegakkan limit emailnya sendiri.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  opts: { failClosed?: boolean } = {},
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const failOpen = (reason: string) => {
    console.error(`rate_limit_fail_open key=${key} reason=${reason}`);
    if (opts.failClosed) return { allowed: false, retryAfterSeconds: 60 };
    return { allowed: true, retryAfterSeconds: 0 };
  };
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const now = new Date();
    const { data, error } = await admin
      .from("rate_limit_counters")
      .select("count, window_start")
      .eq("key", key)
      .maybeSingle();
    if (error) return failOpen("db_select_error");
    const decision = fixedWindowDecision({
      count: (data?.count as number | null) ?? null,
      windowStart: (data?.window_start as string | null) ?? null,
      limit,
      windowSeconds,
      now,
    });
    if (!decision.allowed) return decision;
    if (decision.windowExpired || !data) {
      await admin.from("rate_limit_counters").upsert(
        { key, count: 1, window_start: now.toISOString() },
        { onConflict: "key" },
      );
    } else {
      await admin
        .from("rate_limit_counters")
        .update({ count: (data.count as number) + 1 })
        .eq("key", key);
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    return failOpen("exception");
  }
}
