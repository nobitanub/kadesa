import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

/**
 * POST /api/jobs/retention — job terjadwal (Gate 6 penjadwalan; di sini
 * Route Handler + Bearer CRON_SECRET).
 * - Hapus tombstone >30 hari, sync_operations >90 hari, kunci rate-limit
 *   >24 jam; tiap penghapusan dibatasi LIMIT 1000 (bounded, idempotent —
 *   aman dijalankan berulang).
 * - Tidak mengembalikan isi data, hanya jumlah terhapus per kategori.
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

// S-08: kolom kunci diparameterisasi — `rate_limit_counters` PK-nya `key`
// (bukan `id`); `.select("id")` lama selalu error sehingga kunci rate-limit
// tidak pernah ter-purge dan tabel tumbuh tanpa batas.
async function deleteOld(
  admin: ReturnType<typeof createAdminClient>,
  table: string,
  column: string,
  cutoff: string,
  limit = 1000,
  keyColumn = "id",
): Promise<number> {
  const { data, error } = await admin
    .from(table)
    .select(keyColumn)
    .lt(column, cutoff)
    .limit(limit);
  if (error) {
    console.error(`retention gagal hapus ${table}: ${error.message}`);
    return 0;
  }
  if (!data || data.length === 0) return 0;
  const keys = (data as unknown as Record<string, unknown>[]).map(
    (r) => r[keyColumn] as string,
  );
  const { error: delError } = await admin
    .from(table)
    .delete()
    .in(keyColumn, keys);
  if (delError) {
    console.error(`retention gagal hapus ${table}: ${delError.message}`);
    return 0;
  }
  return data.length;
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!bearerMatches(request)) return unauthorized();
  const admin = createAdminClient();
  const now = Date.now();
  const tombstoneCutoff = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
  const opsCutoff = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
  const rateCutoff = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const [tombstones, operations, rateLimitKeys] = await Promise.all([
    deleteOld(admin, "sync_tombstones", "deleted_at", tombstoneCutoff),
    deleteOld(admin, "sync_operations", "created_at", opsCutoff),
    deleteOld(admin, "rate_limit_counters", "window_start", rateCutoff, 1000, "key"),
  ]);
  return NextResponse.json({
    deleted: { tombstones, sync_operations: operations, rate_limit_keys: rateLimitKeys },
  });
}
