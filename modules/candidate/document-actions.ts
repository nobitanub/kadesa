"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireMembership } from "@/lib/auth/context";
import {
  fail,
  failFromThrown,
  ok,
  ERROR_MESSAGES,
  type ActionResult,
} from "@/lib/action-result";
import { escapeIlikePattern } from "@/lib/utils";
import {
  completeDocumentUploadSchema,
  createDocumentUploadUrlSchema,
  deleteDocumentSchema,
  getDocumentDownloadUrlSchema,
  listDocumentsSchema,
  updateDocumentMetadataSchema,
  type CompleteDocumentUploadInput,
  type CreateDocumentUploadUrlInput,
  type DeleteDocumentInput,
  type GetDocumentDownloadUrlInput,
  type ListDocumentsInput,
  type UpdateDocumentMetadataInput,
} from "@/lib/validations/document";
import {
  documentStoragePath,
  sha256HexBytes,
  verifyFileSignature,
} from "@/lib/storage/verify";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { writeAuditLog } from "@/lib/audit/write";
import { requireWriteContext } from "./helpers";

/**
 * Dokumen (S15) — §5.7 arsitektur: alur upload 3 langkah, bucket privat
 * `kadesa-documents` (10 MB). Visibilitas default private; `public`
 * TIDAK PERNAH dirender/dikembalikan (G1-R08). Unduh via signed URL 15 mnt.
 * Signed upload URL: masa berlaku ditegakkan di completeDocumentUpload
 * (baris metadata dibuat ≤15 mnt sebelum complete — SDK JS tidak
 * menyediakan expiry untuk signed upload URL; lihat laporan backend).
 */

const DOCUMENTS_BUCKET = "kadesa-documents";
const UPLOAD_WINDOW_SECONDS = 900;

export async function listDocuments(
  workspaceId: string,
  input: ListDocumentsInput = {},
): Promise<
  ActionResult<
    {
      id: string;
      title: string;
      category: string;
      visibility: string;
      mimeType: string | null;
      sizeBytes: number;
      uploadedBy: string | null;
      createdAt: string;
    }[]
  >
> {
  const parsed = listDocumentsSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    let query = ctx.supabase
      .from("documents")
      .select("id, title, category, visibility, mime_type, size_bytes, uploaded_by, created_at")
      .eq("workspace_id", workspaceId)
      .neq("visibility", "public");
    if (parsed.data.category) query = query.eq("category", parsed.data.category);
    if (parsed.data.visibility) query = query.eq("visibility", parsed.data.visibility);
    if (parsed.data.q) query = query.ilike("title", `%${escapeIlikePattern(parsed.data.q)}%`);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(parsed.data.limit ?? 20);
    if (error) throw new Error("UNKNOWN");
    // Scoping visibilitas (lapis aplikasi; RLS juga menegakkan):
    // private → uploader + Owner/Admin; team → anggota aktif.
    const rows = (data ?? []).filter((r) => {
      if ((r.visibility as string) === "private") {
        return (
          (r.uploaded_by as string | null) === ctx.user.id ||
          ["owner", "admin"].includes(ctx.role)
        );
      }
      return true;
    });
    return ok(
      rows.map((r) => ({
        id: r.id as string,
        title: r.title as string,
        category: r.category as string,
        visibility: r.visibility as string,
        mimeType: (r.mime_type as string | null) ?? null,
        sizeBytes: r.size_bytes as number,
        uploadedBy: (r.uploaded_by as string | null) ?? null,
        createdAt: r.created_at as string,
      })),
    );
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function createDocumentUploadUrl(
  workspaceId: string,
  input: CreateDocumentUploadUrlInput,
): Promise<
  ActionResult<{ documentId: string; storagePath: string; signedUploadUrl: string; expiresAt: string }>
> {
  const parsed = createDocumentUploadUrlSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "createDocumentUploadUrl");
    // Coordinator/Member hanya boleh visibility 'private' milik sendiri
    // (0002 policy mengizinkan insert; pembatasan Server Action di sini
    // untuk update metadata orang lain — lihat updateDocumentMetadata).
    // createDocumentUploadUrl: semua peran boleh team juga (keputusan §5.7).
    const rl = await checkRateLimit(
      `doc-upload:${ctx.user.id}`,
      RATE_LIMITS.createDocumentUploadUrl.limit,
      RATE_LIMITS.createDocumentUploadUrl.windowSeconds,
    );
    if (!rl.allowed) throw new Error("RATE_LIMITED");
    const admin = createAdminClient();
    const documentId = crypto.randomUUID();
    const storagePath = documentStoragePath(workspaceId, documentId, parsed.data.file_name);
    const { error: insertError } = await admin.from("documents").insert({
      id: documentId,
      workspace_id: workspaceId,
      title: parsed.data.title,
      category: parsed.data.category,
      storage_path: storagePath,
      mime_type: parsed.data.mime_type,
      size_bytes: parsed.data.size_bytes,
      visibility: parsed.data.visibility,
      uploaded_by: ctx.user.id,
    });
    if (insertError) throw new Error("UNKNOWN");
    const { data, error: urlError } = await admin.storage
      .from(DOCUMENTS_BUCKET)
      .createSignedUploadUrl(storagePath);
    if (urlError || !data) {
      await admin.from("documents").delete().eq("id", documentId);
      throw new Error("UNKNOWN");
    }
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "document_upload_started",
      entityType: "document",
      entityId: documentId,
      metadata: { title: parsed.data.title, category: parsed.data.category },
    });
    return ok({
      documentId,
      storagePath,
      signedUploadUrl: data.signedUrl,
      expiresAt: new Date(Date.now() + UPLOAD_WINDOW_SECONDS * 1000).toISOString(),
    });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function completeDocumentUpload(
  workspaceId: string,
  input: CompleteDocumentUploadInput,
): Promise<ActionResult<{ documentId: string; sizeBytes: number }>> {
  const parsed = completeDocumentUploadSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "completeDocumentUpload");
    const admin = createAdminClient();
    const { data: doc } = await admin
      .from("documents")
      .select("id, workspace_id, mime_type, size_bytes, uploaded_by, created_at, storage_path")
      .eq("id", parsed.data.document_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!doc) throw new Error("NOT_FOUND");
    if ((doc.uploaded_by as string | null) !== ctx.user.id) throw new Error("FORBIDDEN");
    if ((doc.storage_path as string | null) !== parsed.data.storage_path) {
      throw new Error("VALIDATION");
    }
    // Jendela upload 15 menit sejak baris metadata dibuat.
    const ageSeconds =
      (Date.now() - new Date(doc.created_at as string).getTime()) / 1000;
    if (ageSeconds > UPLOAD_WINDOW_SECONDS) throw new Error("VALIDATION");
    const { data: blob, error: downloadError } = await admin.storage
      .from(DOCUMENTS_BUCKET)
      .download(parsed.data.storage_path);
    const failUpload = async () => {
      await admin.storage.from(DOCUMENTS_BUCKET).remove([parsed.data.storage_path]);
      await admin.from("documents").delete().eq("id", parsed.data.document_id);
    };
    if (downloadError || !blob) {
      await failUpload();
      throw new Error("VALIDATION");
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length !== parsed.data.size_bytes) {
      await failUpload();
      throw new Error("VALIDATION");
    }
    if (!verifyFileSignature(bytes, doc.mime_type as string)) {
      await failUpload();
      throw new Error("VALIDATION");
    }
    // S-14: hash dihitung SERVER-SIDE dari byte yang diverifikasi —
    // klaim client hanya diterima bila sama persis, bila tidak → tolak.
    const serverHash = sha256HexBytes(bytes);
    if (parsed.data.file_hash && parsed.data.file_hash.toLowerCase() !== serverHash) {
      await failUpload();
      throw new Error("VALIDATION");
    }
    const { error } = await admin
      .from("documents")
      .update({
        size_bytes: bytes.length,
        file_hash: serverHash,
        sync_status: "synced",
        synced_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.document_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "document_uploaded",
      entityType: "document",
      entityId: parsed.data.document_id,
      metadata: { size_bytes: bytes.length },
    });
    return ok({ documentId: parsed.data.document_id, sizeBytes: bytes.length });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function updateDocumentMetadata(
  workspaceId: string,
  input: UpdateDocumentMetadataInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = updateDocumentMetadataSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "updateDocumentMetadata");
    const { data: doc } = await ctx.supabase
      .from("documents")
      .select("id, uploaded_by")
      .eq("id", parsed.data.document_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!doc) throw new Error("NOT_FOUND");
    // Coordinator/Member hanya dokumen miliknya (0008 F-02).
    if (
      ["coordinator", "member"].includes(ctx.role) &&
      (doc.uploaded_by as string | null) !== ctx.user.id
    ) {
      throw new Error("FORBIDDEN");
    }
    if ((parsed.data.visibility as string) === "public") throw new Error("VALIDATION");
    const patch: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.category !== undefined) patch.category = parsed.data.category;
    if (parsed.data.visibility !== undefined) patch.visibility = parsed.data.visibility;
    if (parsed.data.note !== undefined) patch.note = parsed.data.note;
    if (Object.keys(patch).length === 0) throw new Error("VALIDATION");
    const { error } = await ctx.supabase
      .from("documents")
      .update(patch)
      .eq("id", parsed.data.document_id);
    if (error) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "document_updated",
      entityType: "document",
      entityId: parsed.data.document_id,
    });
    return ok({ id: parsed.data.document_id });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function deleteDocument(
  workspaceId: string,
  input: DeleteDocumentInput,
): Promise<ActionResult<{ deleted: boolean }>> {
  const parsed = deleteDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireWriteContext(workspaceId, "manageDocuments", "deleteDocument");
    const admin = createAdminClient();
    const { data: doc } = await admin
      .from("documents")
      .select("id, title, category, storage_path, uploaded_by")
      .eq("id", parsed.data.document_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!doc) throw new Error("NOT_FOUND");
    // Owner/Admin/Editor, atau pemilik dokumen.
    const canDelete =
      ["owner", "admin", "editor"].includes(ctx.role) ||
      (doc.uploaded_by as string | null) === ctx.user.id;
    if (!canDelete) throw new Error("FORBIDDEN");
    // S-14: hapus METADATA dulu (trigger tombstone jalan), lalu objek
    // Storage best-effort — urutan lama (objek dulu) meninggalkan metadata
    // yatim bila hapus metadata gagal. Kegagalan hapus objek dicatat,
    // bukan menggagalkan hapus yang sudah sah.
    const { error } = await admin
      .from("documents")
      .delete()
      .eq("id", parsed.data.document_id);
    if (error) throw new Error("UNKNOWN");
    if (doc.storage_path) {
      const { error: storageError } = await admin.storage
        .from(DOCUMENTS_BUCKET)
        .remove([doc.storage_path as string]);
      if (storageError) {
        console.error(
          `deleteDocument: objek yatim ${doc.storage_path as string} (metadata sudah terhapus)`,
        );
      }
    }
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "document_deleted",
      entityType: "document",
      entityId: parsed.data.document_id,
      metadata: { title: doc.title as string, category: doc.category as string },
    });
    return ok({ deleted: true });
  } catch (error) {
    return failFromThrown(error);
  }
}

export async function getDocumentDownloadUrl(
  workspaceId: string,
  input: GetDocumentDownloadUrlInput,
): Promise<ActionResult<{ signedUrl: string; expiresAt: string }>> {
  const parsed = getDocumentDownloadUrlSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", ERROR_MESSAGES.VALIDATION, parsed.error.flatten().fieldErrors);
  }
  try {
    const ctx = await requireMembership(workspaceId);
    const { data: doc } = await ctx.supabase
      .from("documents")
      .select("id, storage_path, visibility, uploaded_by")
      .eq("id", parsed.data.document_id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!doc || !doc.storage_path) return fail("NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);
    // Scoping visibilitas: private → uploader + Owner/Admin.
    if (
      (doc.visibility as string) === "private" &&
      (doc.uploaded_by as string | null) !== ctx.user.id &&
      !["owner", "admin"].includes(ctx.role)
    ) {
      return fail("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);
    }
    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from(DOCUMENTS_BUCKET)
      .createSignedUrl(doc.storage_path as string, 900);
    if (error || !data) throw new Error("UNKNOWN");
    await writeAuditLog({
      workspaceId,
      actorUserId: ctx.user.id,
      action: "document_downloaded",
      entityType: "document",
      entityId: parsed.data.document_id,
    });
    return ok({
      signedUrl: data.signedUrl,
      expiresAt: new Date(Date.now() + 900 * 1000).toISOString(),
    });
  } catch (error) {
    return failFromThrown(error);
  }
}
