import { z } from "zod";

/** 8 kategori program kanonik (Gate 1 T-6) — disalin di sini supaya lib tidak mengimpor modules. */
export const PROGRAM_CATEGORIES = [
  "Infrastruktur",
  "Ekonomi & UMKM",
  "Kesehatan",
  "Pendidikan",
  "Sosial & Keagamaan",
  "Lingkungan",
  "Pemuda & Olahraga",
  "Lainnya",
] as const;

export const programCategorySchema = z.enum(PROGRAM_CATEGORIES);

export const createProgramSchema = z
  .object({
    title: z.string().trim().min(3, "Judul program minimal 3 karakter.").max(120),
    description: z.string().trim().max(5000).optional(),
    category: programCategorySchema,
    owner_user_id: z.string().uuid().optional().nullable(),
    start_date: z.string().date().optional().nullable(),
    end_date: z.string().date().optional().nullable(),
  })
  .refine(
    (v) => !v.start_date || !v.end_date || v.end_date >= v.start_date,
    { message: "Tanggal selesai harus setelah tanggal mulai.", path: ["end_date"] },
  );

export type CreateProgramInput = z.infer<typeof createProgramSchema>;

export const updateProgramSchema = z
  .object({
    program_id: z.string().uuid(),
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    category: programCategorySchema.optional(),
    owner_user_id: z.string().uuid().nullable().optional(),
    start_date: z.string().date().nullable().optional(),
    end_date: z.string().date().nullable().optional(),
  })
  .refine(
    (v) => !v.start_date || !v.end_date || v.end_date >= v.start_date,
    { message: "Tanggal selesai harus setelah tanggal mulai.", path: ["end_date"] },
  );

export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;

export const changeProgramStatusSchema = z.object({
  program_id: z.string().uuid(),
  to_status: z.enum(["idea", "planned", "active", "paused", "completed", "archived"]),
});

export type ChangeProgramStatusInput = z.infer<typeof changeProgramStatusSchema>;

export const archiveProgramSchema = z.object({
  program_id: z.string().uuid(),
  confirm: z.literal(true),
});

export type ArchiveProgramInput = z.infer<typeof archiveProgramSchema>;

export const listProgramsSchema = z.object({
  status: z.enum(["idea", "planned", "active", "paused", "completed", "archived", "active-except-archived"]).optional(),
  category: programCategorySchema.optional(),
  q: z.string().trim().max(120).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export type ListProgramsInput = z.infer<typeof listProgramsSchema>;
