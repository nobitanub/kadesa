import { z } from "zod";

export const createTaskSchema = z.object({
  title: z.string().trim().min(3, "Judul tugas minimal 3 karakter.").max(120),
  description: z.string().trim().max(5000).optional().nullable(),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  assignee_user_id: z.string().uuid().optional().nullable(),
  due_at: z.string().datetime({ offset: true }).optional().nullable(),
  program_id: z.string().uuid().optional().nullable(),
  event_id: z.string().uuid().optional().nullable(),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z.object({
  task_id: z.string().uuid(),
  title: z.string().trim().min(3).max(120).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  assignee_user_id: z.string().uuid().nullable().optional(),
  due_at: z.string().datetime({ offset: true }).nullable().optional(),
  program_id: z.string().uuid().nullable().optional(),
  event_id: z.string().uuid().nullable().optional(),
});

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const changeTaskStatusSchema = z.object({
  task_id: z.string().uuid(),
  to_status: z.enum(["todo", "in_progress", "blocked", "done", "cancelled"]),
  note: z.string().trim().max(500).optional(),
});

export type ChangeTaskStatusInput = z.infer<typeof changeTaskStatusSchema>;

export const assignTaskSchema = z.object({
  task_id: z.string().uuid(),
  assignee_user_id: z.string().uuid(),
});

export type AssignTaskInput = z.infer<typeof assignTaskSchema>;

export const unassignTaskSchema = z.object({
  task_id: z.string().uuid(),
});

export type UnassignTaskInput = z.infer<typeof unassignTaskSchema>;

export const listTasksSchema = z.object({
  status: z.enum(["todo", "in_progress", "blocked", "done", "cancelled", "aktif", "terlambat"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  assignee_user_id: z.string().uuid().optional(),
  program_id: z.string().uuid().optional(),
  event_id: z.string().uuid().optional(),
  due_before: z.string().datetime({ offset: true }).optional(),
  q: z.string().trim().max(120).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export type ListTasksInput = z.infer<typeof listTasksSchema>;
