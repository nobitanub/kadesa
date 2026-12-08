import { afterEach, describe, expect, it } from "vitest";
import {
  resolveSyncState,
  setLastWorkspaceId,
  syncStatusLabel,
} from "@/lib/sync/status";
import { LAST_WORKSPACE_ID_KEY } from "@/lib/sync/types";

describe("status sinkron tampilan (F-04, QA Gate 2)", () => {
  afterEach(() => {
    window.localStorage.removeItem(LAST_WORKSPACE_ID_KEY);
  });

  it("tanpa workspace id → unknown, apa pun koneksi/antreannya", () => {
    expect(
      resolveSyncState({ isOnline: true, pendingCount: 0, hasWorkspaceId: false }),
    ).toBe("unknown");
    expect(
      resolveSyncState({ isOnline: false, pendingCount: 0, hasWorkspaceId: false }),
    ).toBe("unknown");
    expect(
      resolveSyncState({ isOnline: true, pendingCount: 3, hasWorkspaceId: false }),
    ).toBe("unknown");
  });

  it("dengan workspace id → online bila antrean kosong", () => {
    expect(
      resolveSyncState({ isOnline: true, pendingCount: 0, hasWorkspaceId: true }),
    ).toBe("online");
  });

  it("dengan workspace id → pending bila antrean tidak kosong", () => {
    expect(
      resolveSyncState({ isOnline: true, pendingCount: 2, hasWorkspaceId: true }),
    ).toBe("pending");
  });

  it("dengan workspace id → offline bila tidak ada koneksi", () => {
    expect(
      resolveSyncState({ isOnline: false, pendingCount: 0, hasWorkspaceId: true }),
    ).toBe("offline");
  });

  it("label unknown tidak mengklaim tersinkron", () => {
    expect(syncStatusLabel("unknown", 0)).toBe("Status sinkron belum tersedia");
    expect(syncStatusLabel("online", 0)).toBe("Tersinkron");
    expect(syncStatusLabel("pending", 2)).toBe("2 perubahan menunggu sinkron");
    expect(syncStatusLabel("offline", 0)).toBe(
      "Offline — perubahan tersimpan di perangkat",
    );
  });

  it("setLastWorkspaceId menulis flag workspace aktif", () => {
    const wsId = "11111111-1111-4111-8111-111111111111";
    expect(setLastWorkspaceId(wsId)).toBe(true);
    expect(window.localStorage.getItem(LAST_WORKSPACE_ID_KEY)).toBe(wsId);
  });

  it("setLastWorkspaceId menolak id tidak valid dan tidak menulis apa pun", () => {
    expect(setLastWorkspaceId("../jahat")).toBe(false);
    expect(setLastWorkspaceId("")).toBe(false);
    expect(window.localStorage.getItem(LAST_WORKSPACE_ID_KEY)).toBeNull();
  });
});
