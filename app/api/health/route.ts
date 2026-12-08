import { NextResponse } from "next/server";

/**
 * GET /api/health — wajib ada di Gate 2 (Gate 1 §4.2).
 * Status minimal + build id. TANPA env var, URL DB, atau diagnostik provider.
 */
export function GET() {
  return NextResponse.json({
    status: "ok",
    build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev",
    time: new Date().toISOString(),
  });
}
