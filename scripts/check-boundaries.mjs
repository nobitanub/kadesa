#!/usr/bin/env node
/**
 * check-boundaries — penegakan ADR 0002 di CI (tanpa dependensi tambahan).
 *
 * Aturan:
 *  R1. UI (app/, components/) TIDAK BOLEH mengimpor:
 *      - "@/lib/supabase/*" (klien DB langsung; hanya Server Action/lib auth)
 *      - "@/lib/env" (env hanya untuk kode server)
 *      - "modules/<domain>/actions" LINTAS domain? — tidak: UI boleh impor action
 *        domain mana pun (UI hanya boleh impor Server Action).
 *      - service-role / SUPABASE_SERVICE_ROLE_KEY
 *      Pengecualian (Gate 3): `app/api/**` adalah Route Handler — kode
 *      server-only yang tidak pernah dikirim ke client; R1 tidak berlaku
 *      di sana (arsitek §5.9 mewajibkan sync/jobs sebagai Route Handler
 *      yang memakai klien Supabase server/admin + CRON_SECRET).
 *  R2. Service satu domain DILARANG mengimpor service domain lain:
 *      modules/candidate, modules/workspace, modules/billing,
 *      modules/platform TIDAK BOLEH saling mengimpor (kecuali tipe dari
 *      lib/ dan modules/platform/registry).
 *  R3. TIDAK ADA file yang mengimpor modules/governance (dorman).
 *  R4. TIDAK ADA impor "@/lib/supabase/server" dari Client Component
 *      ("use client").
 *  R5. Hanya `lib/supabase/admin.ts` yang boleh memanggil
 *      `env.serviceRoleKey()` (G3-R05, F-08).
 *  R6. `signOut` dari `lib/auth/actions.ts` hanya boleh diimpor oleh
 *      `components/auth/logout-button.tsx` (G3-R03, F-05).
 *
 * Keluar 1 bila ada pelanggaran; dipakai `npm run check:boundaries`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SCAN_DIRS = ["app", "components", "modules", "lib", "hooks"];

const violations = [];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

function moduleOf(file) {
  const rel = relative(ROOT, file).replaceAll("\\", "/");
  const m = rel.match(/^modules\/([^/]+)\//);
  return m ? m[1] : null;
}

for (const dir of SCAN_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    const rel = relative(ROOT, file).replaceAll("\\", "/");
    const src = readFileSync(file, "utf8");
    const isClient = /^\s*["']use client["']/.test(src);
    const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);

    for (const imp of imports) {
      // R1 — UI tidak boleh impor supabase/env langsung.
      // Route Handler (app/api/**) dikecualikan: server-only, bukan UI.
      if ((rel.startsWith("app/") || rel.startsWith("components/")) &&
          !rel.startsWith("app/api/") &&
          (imp.startsWith("@/lib/supabase/") || imp === "@/lib/env")) {
        violations.push(`${rel}: UI mengimpor ${imp} (ADR 0002 R1 — pakai Server Action)`);
      }
      // R4 — Client Component tidak boleh impor server supabase client.
      if (isClient && imp === "@/lib/supabase/server") {
        violations.push(`${rel}: Client Component mengimpor ${imp} (ADR 0002 R4)`);
      }
      // R3 — governance dorman.
      if (imp.includes("modules/governance")) {
        violations.push(`${rel}: mengimpor modules/governance yang masih dorman (ADR 0002 R3)`);
      }
      // R2 — impor lintas domain.
      const fromModule = moduleOf(file);
      const toModule = (imp.match(/^@\/modules\/([^/]+)/) || [])[1];
      if (fromModule && toModule && fromModule !== toModule) {
        violations.push(`${rel}: ${fromModule} mengimpor ${toModule} (ADR 0002 R2 — lintas domain)`);
      }
      // R5 — service-role hanya dari lib/supabase/admin.ts.
      if (
        imp === "@/lib/env" &&
        /serviceRoleKey\s*\(/.test(src) &&
        rel !== "lib/supabase/admin.ts"
      ) {
        violations.push(`${rel}: memanggil env.serviceRoleKey() di luar lib/supabase/admin.ts (ADR 0002 R5)`);
      }
      // R6 — signOut hanya diimpor LogoutButton.
      if (
        imp === "@/lib/auth/actions" &&
        /\bsignOut\b/.test(src) &&
        rel !== "components/auth/logout-button.tsx"
      ) {
        violations.push(`${rel}: mengimpor signOut di luar components/auth/logout-button.tsx (ADR 0002 R6)`);
      }
      // Service-role key tidak pernah diimpor dari kode non-server.
      if (imp.includes("service") && /SUPABASE_SERVICE_ROLE_KEY/.test(src) && isClient) {
        violations.push(`${rel}: Client Component menyentuh service-role key (ADR 0004)`);
      }
    }
    if (/SUPABASE_SERVICE_ROLE_KEY/.test(src) && (rel.startsWith("app/") || rel.startsWith("components/"))) {
      violations.push(`${rel}: UI menyentuh SUPABASE_SERVICE_ROLE_KEY (ADR 0004)`);
    }
  }
}

if (violations.length > 0) {
  console.error("⛔ Pelanggaran batas modul (ADR 0002):");
  for (const v of violations) console.error("  - " + v);
  process.exit(1);
}
console.log("✅ Batas modul OK (ADR 0002).");
