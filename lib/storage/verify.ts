import { createHash } from "node:crypto";

/**
 * Verifikasi file Storage (G3-R23): path kanonik segmen pertama = UUID
 * workspace; nama file disanitasi server; signature (magic bytes)
 * diperiksa di completeDocumentUpload / completePaymentProofUpload —
 * ekstensi/MIME klaim saja tidak cukup (MIME palsu ditolak + objek dihapus).
 */

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return cleaned || "file";
}

export function documentStoragePath(
  workspaceId: string,
  documentId: string,
  fileName: string,
): string {
  return `${workspaceId}/dokumen/${documentId}/${sanitizeFileName(fileName)}`;
}

export function paymentProofStoragePath(
  workspaceId: string,
  subscriptionId: string,
  paymentId: string,
  fileName: string,
): string {
  return `${workspaceId}/${subscriptionId}/${paymentId}/${sanitizeFileName(fileName)}`;
}

/**
 * S-07: path bukti bayar dari client HANYA sah bila tepat di bawah prefix
 * kanonik `<workspace_id>/<subscription_id>/<payment_id>/` — menolak path
 * lintas workspace/langganan/pembayaran (termasuk `..` / segmen kosong).
 */
export function isPaymentProofStoragePath(
  workspaceId: string,
  subscriptionId: string,
  paymentId: string,
  storagePath: string,
): boolean {
  const prefix = `${workspaceId}/${subscriptionId}/${paymentId}/`;
  if (!storagePath.startsWith(prefix)) return false;
  const rest = storagePath.slice(prefix.length);
  if (!rest || rest.includes("/") || rest.includes("..")) return false;
  return rest === sanitizeFileName(rest);
}

/** SHA-256 hex dari byte file — dihitung SERVER-SIDE (S-14), bukan klaim client. */
export function sha256HexBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Cek magic bytes sederhana per MIME (cukup untuk menolak MIME palsu). */
export function verifyFileSignature(bytes: Uint8Array, mime: string): boolean {
  const startsWith = (prefix: number[]): boolean =>
    prefix.every((b, i) => bytes[i] === b);
  switch (mime) {
    case "application/pdf":
      return startsWith([0x25, 0x50, 0x44, 0x46]); // %PDF
    case "image/png":
      return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
      return startsWith([0xff, 0xd8, 0xff]);
    case "image/webp":
      return (
        startsWith([0x52, 0x49, 0x46, 0x46]) && // RIFF
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 // WEBP
      );
    case "application/msword":
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.ms-excel":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return startsWith([0x50, 0x4b, 0x03, 0x04]); // ZIP PK\x03\x04
    case "text/plain":
    case "text/csv":
      // Teks: tolak bila mengandung byte NUL di 1 KB pertama.
      return !bytes.slice(0, 1024).includes(0);
    default:
      return false;
  }
}
