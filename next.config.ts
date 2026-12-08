import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Produksi: jangan pernah membocorkan env/server ke browser.
  // Service-role key TIDAK PERNAH ada di bundle klien (G1 ADR 0004).
  experimental: {
    // Server Actions adalah satu-satunya jalur mutasi (ADR 0006).
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
