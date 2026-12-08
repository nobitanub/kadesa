import { NextResponse } from "next/server";
import { checkRateLimit, hashClientIp, RATE_LIMITS } from "@/lib/rate-limit";

/**
 * GET /api/health — wajib ada di Gate 2 (Gate 1 §4.2).
 * Status minimal + build id. TANPA env var, URL DB, atau diagnostik provider.
 * S-08: rate limit 60/mnt per IP ditegakkan (sebelumnya entri
 * RATE_LIMITS.health didefinisikan tapi tidak pernah dipakai).
 */
export async function GET() {
  const rl = await checkRateLimit(
    `health:${await hashClientIp()}`,
    RATE_LIMITS.health.limit,
    RATE_LIMITS.health.windowSeconds,
    { failClosed: true },
  );
  if (!rl.allowed) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }
  return NextResponse.json({
    status: "ok",
    build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev",
    time: new Date().toISOString(),
  });
}
