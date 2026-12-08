import { z } from "zod";

/** 6 kategori dokumen kanonik (Gate 1 T-6). */
export const DOCUMENT_CATEGORIES = [
  "Identitas",
  "Visi-misi",
  "Program",
  "Agenda/Notulen",
  "Surat",
  "Lainnya",
] as const;

/** Allowlist MIME bucket kadesa-documents (0005). */
export const DOCUMENT_MIME_ALLOWLIST = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
] as const;

/** Allowlist MIME bukti bayar (0005): jpeg/png/webp/pdf. */
export const PAYMENT_PROOF_MIME_ALLOWLIST = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;

export const createDocumentUploadUrlSchema = z.object({
  title: z.string().trim().min(3, "Judul dokumen minimal 3 karakter.").max(120),
  category: z.enum(DOCUMENT_CATEGORIES),
  visibility: z.enum(["private", "team"], {
    errorMap: () => ({ message: "Visibilitas hanya 'private' atau 'team'." }),
  }),
  mime_type: z.enum(DOCUMENT_MIME_ALLOWLIST),
  size_bytes: z.number().int().min(1).max(DOCUMENT_MAX_BYTES),
  file_name: z.string().trim().min(1).max(120),
});

export type CreateDocumentUploadUrlInput = z.infer<typeof createDocumentUploadUrlSchema>;

export const completeDocumentUploadSchema = z.object({
  document_id: z.string().uuid(),
  storage_path: z.string().min(1).max(300),
  size_bytes: z.number().int().min(1).max(DOCUMENT_MAX_BYTES),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/i, "Hash file harus sha256 hex.").optional(),
});

export type CompleteDocumentUploadInput = z.infer<typeof completeDocumentUploadSchema>;

export const updateDocumentMetadataSchema = z.object({
  document_id: z.string().uuid(),
  title: z.string().trim().min(3).max(120).optional(),
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  visibility: z.enum(["private", "team"]).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

export type UpdateDocumentMetadataInput = z.infer<typeof updateDocumentMetadataSchema>;

export const deleteDocumentSchema = z.object({
  document_id: z.string().uuid(),
  confirm: z.literal(true),
});

export type DeleteDocumentInput = z.infer<typeof deleteDocumentSchema>;

export const getDocumentDownloadUrlSchema = z.object({
  document_id: z.string().uuid(),
});

export type GetDocumentDownloadUrlInput = z.infer<typeof getDocumentDownloadUrlSchema>;

export const listDocumentsSchema = z.object({
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  visibility: z.enum(["private", "team"]).optional(),
  q: z.string().trim().max(120).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export type ListDocumentsInput = z.infer<typeof listDocumentsSchema>;
