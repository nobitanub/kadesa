import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearLocalData,
  dbNameForWorkspace,
  dequeue,
  enqueue,
  loadQueue,
  markAttempt,
  saveQueue,
} from "@/lib/sync/queue";
import type { QueuedMutation } from "@/lib/sync/types";

describe("antrean offline (fondasi sinkron G1-R18, ADR 0010)", () => {
  const empty: QueuedMutation[] = [];
  // UUID workspace valid (nama database = kadesa_local_<workspaceId>).
  const wsA = "11111111-1111-4111-8111-111111111111";
  const wsB = "22222222-2222-4222-8222-222222222222";

  afterEach(async () => {
    // Bersihkan database tes antar-tes (bukan bagian perilaku produk).
    await clearLocalData(wsA).catch(() => undefined);
    await clearLocalData(wsB).catch(() => undefined);
  });

  it("enqueue menambah draf berisiko rendah", () => {
    const q = enqueue(empty, "task.draft", { title: "Siapkan musyawarah" });
    expect(q).toHaveLength(1);
    expect(q[0].kind).toBe("task.draft");
    expect(q[0].attempts).toBe(0);
    // Payload draf TIDAK BOLEH membawa workspace_id/role/actor.
    expect(q[0].payload).not.toHaveProperty("workspace_id");
    expect(q[0].payload).not.toHaveProperty("role");
  });

  it("dequeue menghapus berdasarkan id", () => {
    const q = enqueue(empty, "event.draft", { title: "Musyawarah" });
    expect(dequeue(q, q[0].id)).toHaveLength(0);
    expect(dequeue(q, "id-lain")).toHaveLength(1);
  });

  it("markAttempt menaikkan percobaan kirim", () => {
    const q = enqueue(empty, "program.draft", { title: "Jalan dusun" });
    const q2 = markAttempt(q, q[0].id);
    expect(q2[0].attempts).toBe(1);
  });

  it("nama database memuat workspace id (satu database per workspace)", () => {
    expect(dbNameForWorkspace(wsA)).toBe(`kadesa_local_${wsA}`);
    expect(dbNameForWorkspace(wsA)).not.toBe(dbNameForWorkspace(wsB));
  });

  it("persistensi: save lalu load mengembalikan antrean yang sama", async () => {
    const q = enqueue(empty, "task.draft", { title: "Siapkan musyawarah" });
    await saveQueue(wsA, q);
    const loaded = await loadQueue(wsA);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(q[0].id);
    expect(loaded[0].kind).toBe("task.draft");
    expect(loaded[0].payload).toEqual({ title: "Siapkan musyawarah" });
  });

  it("load antrean kosong mengembalikan []", async () => {
    expect(await loadQueue(wsA)).toEqual([]);
  });

  it("antrean terisolasi per workspace (tidak bocor lintas-workspace)", async () => {
    const q = enqueue(empty, "event.draft", { title: "Musyawarah" });
    await saveQueue(wsA, q);
    expect(await loadQueue(wsB)).toEqual([]);
    expect(await loadQueue(wsA)).toHaveLength(1);
  });

  it("save menimpa antrean lama (bukan menumpuk duplikat)", async () => {
    const q1 = enqueue(empty, "task.draft", { title: "Satu" });
    await saveQueue(wsA, q1);
    const q2 = dequeue(q1, q1[0].id);
    await saveQueue(wsA, q2);
    expect(await loadQueue(wsA)).toEqual([]);
  });

  it("hapus saat logout: clearLocalData mengosongkan antrean workspace itu saja", async () => {
    await saveQueue(wsA, enqueue(empty, "task.draft", { title: "A" }));
    await saveQueue(wsB, enqueue(empty, "task.draft", { title: "B" }));
    await clearLocalData(wsA);
    expect(await loadQueue(wsA)).toEqual([]);
    // Workspace lain tidak ikut terhapus.
    expect(await loadQueue(wsB)).toHaveLength(1);
  });

  it("workspace id tidak valid: load mengembalikan [] dan save menolak", async () => {
    expect(await loadQueue("")).toEqual([]);
    expect(await loadQueue("../jahat")).toEqual([]);
    await expect(saveQueue("", [])).rejects.toThrow(TypeError);
    await expect(clearLocalData("")).rejects.toThrow(TypeError);
  });
});
