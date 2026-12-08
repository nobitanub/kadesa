import { z } from "zod";

export const createEventSchema = z
  .object({
    title: z.string().trim().min(3, "Judul agenda minimal 3 karakter.").max(120),
    description: z.string().trim().max(5000).optional(),
    location_text: z.string().trim().max(200).optional().nullable(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    owner_user_id: z.string().uuid().optional().nullable(),
    program_id: z.string().uuid().optional().nullable(),
    participants: z.array(z.string().uuid()).max(50).optional(),
  })
  .refine((v) => new Date(v.ends_at).getTime() > new Date(v.starts_at).getTime(), {
    message: "Waktu selesai harus setelah waktu mulai.",
    path: ["ends_at"],
  });

export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z
  .object({
    event_id: z.string().uuid(),
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    location_text: z.string().trim().max(200).nullable().optional(),
    starts_at: z.string().datetime({ offset: true }).optional(),
    ends_at: z.string().datetime({ offset: true }).optional(),
    owner_user_id: z.string().uuid().nullable().optional(),
    program_id: z.string().uuid().nullable().optional(),
    participants: z.array(z.string().uuid()).max(50).optional(),
  })
  .refine(
    (v) =>
      !v.starts_at || !v.ends_at ||
      new Date(v.ends_at).getTime() > new Date(v.starts_at).getTime(),
    { message: "Waktu selesai harus setelah waktu mulai.", path: ["ends_at"] },
  );

export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const cancelEventSchema = z.object({
  event_id: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
});

export type CancelEventInput = z.infer<typeof cancelEventSchema>;

export const recordEventOutcomeSchema = z.object({
  event_id: z.string().uuid(),
  outcome_notes: z.string().trim().min(1, "Hasil agenda wajib diisi.").max(5000),
  follow_up_task: z
    .object({
      title: z.string().trim().min(3).max(120),
      assignee_user_id: z.string().uuid().optional(),
    })
    .optional(),
});

export type RecordEventOutcomeInput = z.infer<typeof recordEventOutcomeSchema>;

export const changeEventStatusSchema = z.object({
  event_id: z.string().uuid(),
  to_status: z.enum(["planned", "confirmed", "completed", "cancelled"]),
});

export type ChangeEventStatusInput = z.infer<typeof changeEventStatusSchema>;

export const listEventsSchema = z.object({
  filter: z.enum(["hari-ini", "mendatang", "lalu", "semua"]).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  q: z.string().trim().max(120).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export type ListEventsInput = z.infer<typeof listEventsSchema>;
