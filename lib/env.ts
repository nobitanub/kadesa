/**
 * Env — dibaca sekali, divalidasi di server.
 * Service-role key TIDAK PERNAH diawali NEXT_PUBLIC_ dan tidak pernah
 * diimpor dari kode client (ADR 0004).
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variabel lingkungan ${name} belum diisi. Lihat .env.example.`);
  }
  return value;
}

export const env = {
  supabase: {
    url: () => required("NEXT_PUBLIC_SUPABASE_URL"),
    anonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    /** Server-only. Jangan panggil dari Client Component. */
    serviceRoleKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  },
  appUrl: () =>
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  billingMode: () =>
    (process.env.BILLING_MODE ?? "manual") as "manual",
  /** Rahasia job terjadwal (Gate 3, B10). Server-only; kosong = job ditolak. */
  cronSecret: () => process.env.CRON_SECRET ?? "",
};
