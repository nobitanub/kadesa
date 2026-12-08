import { z } from "zod";

/** Slug profil calon: lowercase alfanumerik + hyphen. */
export const candidateSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug hanya huruf kecil, angka, dan tanda hubung.")
  .max(80);

/** Nomor telepon publik: 9–15 digit; spasi/strip dinormalisasi, titik/kurung ditolak. */
export const publicPhoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^\+?[0-9]{9,15}$/.test(v), {
    message: "Nomor telepon harus 9–15 digit (spasi/strip diizinkan, titik/kurung tidak).",
  });

export const updateCandidateProfileSchema = z.object({
  public_name: z.string().trim().min(3, "Nama publik minimal 3 karakter.").max(80),
  biography: z.string().trim().min(20, "Biografi minimal 20 karakter.").max(500),
  public_email: z.string().email("Masukkan alamat email yang valid.").max(100).optional().nullable(),
  public_phone: publicPhoneSchema.optional().nullable(),
  public_slug: candidateSlugSchema.optional(),
});

export type UpdateCandidateProfileInput = z.infer<typeof updateCandidateProfileSchema>;

export const publishCandidateProfileSchema = z.object({
  confirm: z.literal(true),
});

export type PublishCandidateProfileInput = z.infer<typeof publishCandidateProfileSchema>;

/** Visi: title literal 'Visi', body 20–280. Misi: title 3–80, body 10–500. */
export const upsertVisionMissionItemSchema = z
  .object({
    id: z.string().uuid().optional(),
    kind: z.enum(["vision", "mission"]),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(5000),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "vision") {
      if (v.title !== "Visi") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Judul visi harus 'Visi'.", path: ["title"] });
      }
      if (v.body.length < 20 || v.body.length > 280) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Visi harus 20–280 karakter.", path: ["body"] });
      }
    } else {
      if (v.title.length < 3 || v.title.length > 80) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Judul misi harus 3–80 karakter.", path: ["title"] });
      }
      if (v.body.length < 10 || v.body.length > 500) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Misi harus 10–500 karakter.", path: ["body"] });
      }
    }
  });

export type UpsertVisionMissionItemInput = z.infer<typeof upsertVisionMissionItemSchema>;

export const publishVisionMissionItemSchema = z.object({
  item_id: z.string().uuid(),
  scope: z.enum(["item", "section"]),
});

export type PublishVisionMissionItemInput = z.infer<typeof publishVisionMissionItemSchema>;

export const reorderVisionMissionItemSchema = z.object({
  item_id: z.string().uuid(),
  direction: z.enum(["up", "down"]),
});

export type ReorderVisionMissionItemInput = z.infer<typeof reorderVisionMissionItemSchema>;

export const deleteVisionMissionItemSchema = z.object({
  item_id: z.string().uuid(),
  confirm: z.literal(true),
});

export type DeleteVisionMissionItemInput = z.infer<typeof deleteVisionMissionItemSchema>;
