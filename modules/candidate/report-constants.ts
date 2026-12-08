import { z } from "zod";

/**
 * Konstanta + skema laporan — DIPISAH dari report-actions.ts karena file
 * "use server" hanya boleh mengekspor fungsi async (aturan Next.js build).
 * report-actions.ts mengimpor dari sini; UI mengimpor konstanta dari sini.
 */

/** Preset default laporan 30 hari (G1-Q7 / G3-R15). */
export const REPORT_DEFAULT_RANGE_DAYS = 30;

/** Skema export laporan operasional (CSV + ringkasan .txt). */
export const exportOperationalReportSchema = z.object({
  scope: z.enum(["workspace", "own"]),
  range: z.object({
    from: z.string().date(),
    to: z.string().date(),
  }),
  sections: z.array(z.enum(["tasks", "events", "programs", "documents"])).min(1),
});

export type ExportOperationalReportInput = z.infer<typeof exportOperationalReportSchema>;

/** Skema pencarian workspace (topbar): kata kunci 2–120 karakter. */
export const searchWorkspaceSchema = z.object({
  q: z.string().trim().min(2, "Kata kunci minimal 2 karakter.").max(120),
});
