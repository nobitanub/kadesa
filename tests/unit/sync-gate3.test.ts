import { describe, expect, it } from "vitest";
import { fixedWindowDecision, hashRateLimitValue } from "@/lib/rate-limit";
import {
  sanitizeFileName,
  documentStoragePath,
  paymentProofStoragePath,
  verifyFileSignature,
} from "@/lib/storage/verify";
import {
  isSyncableOfflineEntity,
  syncOpSchema,
  syncPushBodySchema,
} from "@/lib/validations/sync";
import {
  backoffDelayMs,
  resolveSyncState,
} from "@/lib/sync/status";
import { nextRetryDelayMs } from "@/lib/sync/engine";

describe("fixedWindowDecision", () => {
  const limit = 5;
  const windowSeconds = 60;
  const now = new Date("2026-12-08T05:00:00Z");

  it("jendela baru → allowed", () => {
    expect(
      fixedWindowDecision({ count: null, windowStart: null, limit, windowSeconds, now }),
    ).toEqual({ allowed: true, retryAfterSeconds: 0, windowExpired: true });
  });

  it("di bawah limit → allowed", () => {
    const d = fixedWindowDecision({
      count: 4,
      windowStart: "2026-12-08T04:59:30Z",
      limit,
      windowSeconds,
      now,
    });
    expect(d.allowed).toBe(true);
    expect(d.windowExpired).toBe(false);
  });

  it("mencapai limit → ditolak + retryAfter", () => {
    const d = fixedWindowDecision({
      count: 5,
      windowStart: "2026-12-08T04:59:30Z",
      limit,
      windowSeconds,
      now,
    });
    expect(d.allowed).toBe(false);
    expect(d.retryAfterSeconds).toBe(30);
  });

  it("jendela kedaluwarsa → allowed lagi", () => {
    const d = fixedWindowDecision({
      count: 5,
      windowStart: "2026-12-08T04:58:00Z",
      limit,
      windowSeconds,
      now,
    });
    expect(d.allowed).toBe(true);
    expect(d.windowExpired).toBe(true);
  });

  it("kunci di-hash (bukan nilai mentah)", () => {
    const h = hashRateLimitValue("user@example.com");
    expect(h).toHaveLength(64);
    expect(h).not.toContain("user@example.com");
  });
});

describe("verifyFileSignature + path kanonik", () => {
  const ws = "11111111-1111-4111-8111-111111111111";

  it("PDF asli lolos, PNG berkedok PDF ditolak", () => {
    expect(
      verifyFileSignature(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), "application/pdf"),
    ).toBe(true);
    expect(
      verifyFileSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "application/pdf"),
    ).toBe(false);
  });

  it("PNG/JPEG/WebP magic bytes", () => {
    expect(
      verifyFileSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"),
    ).toBe(true);
    expect(
      verifyFileSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"),
    ).toBe(true);
    expect(
      verifyFileSignature(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
        "image/webp",
      ),
    ).toBe(true);
  });

  it("MIME tak dikenal ditolak", () => {
    expect(verifyFileSignature(new Uint8Array([1, 2, 3]), "application/octet-stream")).toBe(false);
  });

  it("sanitizeFileName membuang traversal + kontrol", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("")).toBe("file");
  });

  it("path kanonik segmen pertama = workspace", () => {
    expect(documentStoragePath(ws, "doc-1", "surat.pdf")).toBe(
      `${ws}/dokumen/doc-1/surat.pdf`,
    );
    expect(paymentProofStoragePath(ws, "sub-1", "pay-1", "bukti.png")).toBe(
      `${ws}/sub-1/pay-1/bukti.png`,
    );
  });
});

describe("sync — validasi + status + backoff", () => {
  it("hanya task/event/program bisa diterapkan offline (G3-R10)", () => {
    expect(isSyncableOfflineEntity("task")).toBe(true);
    expect(isSyncableOfflineEntity("document_meta")).toBe(false);
    expect(isSyncableOfflineEntity("vision_mission_item")).toBe(false);
    expect(isSyncableOfflineEntity("candidate_profile")).toBe(false);
  });

  it("syncOpSchema menolak operasi tak dikenal", () => {
    const base = {
      op_id: "11111111-1111-4111-8111-111111111111",
      entity_type: "task",
      entity_local_id: "local-1",
      operation: "create",
      payload: { title: "Tugas" },
      client_updated_at: "2026-12-08T05:00:00.000Z",
    };
    expect(syncOpSchema.safeParse(base).success).toBe(true);
    expect(syncOpSchema.safeParse({ ...base, operation: "delete" }).success).toBe(false);
  });

  it("push menolak >50 op", () => {
    const op = {
      op_id: "11111111-1111-4111-8111-111111111111",
      entity_type: "task",
      entity_local_id: "local-1",
      operation: "create",
      payload: {},
      client_updated_at: "2026-12-08T05:00:00.000Z",
    };
    expect(syncPushBodySchema.safeParse({ ops: Array(51).fill(op) }).success).toBe(false);
    expect(syncPushBodySchema.safeParse({ ops: [op] }).success).toBe(true);
  });

  it("konflik mengalahkan error/offline/pending", () => {
    expect(
      resolveSyncState({
        isOnline: true,
        pendingCount: 3,
        hasWorkspaceId: true,
        conflictCount: 2,
      }),
    ).toBe("conflict");
    expect(
      resolveSyncState({
        isOnline: true,
        pendingCount: 0,
        hasWorkspaceId: true,
        lastError: "sync_failed",
      }),
    ).toBe("error");
    expect(
      resolveSyncState({ isOnline: true, pendingCount: 0, hasWorkspaceId: false }),
    ).toBe("unknown");
  });

  it("backoff 1→2→4→8→…→maks 60 dtk", () => {
    expect(backoffDelayMs(0)).toBe(1000);
    expect(backoffDelayMs(1)).toBe(2000);
    expect(backoffDelayMs(2)).toBe(4000);
    expect(backoffDelayMs(10)).toBe(60_000);
    expect(nextRetryDelayMs(3)).toBe(8000);
  });
});
