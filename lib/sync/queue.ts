import {
  LAST_WORKSPACE_ID_KEY,
  type QueuedMutation,
  type QueuedMutationKind,
} from "./types";

/**
 * Antrean offline — fungsi murni atas array (mudah diuji) + persistensi
 * IndexedDB, satu database per workspace (ADR 0010 §1, G2-R03).
 * Antrean HANYA menyimpan draf berisiko rendah (lihat lib/sync/types.ts).
 *
 *  - Nama database: `kadesa_local_<workspaceId>` — workspace id didapat
 *    dari context/session (parameter), JANGAN PERNAH dari payload antrean.
 *  - Token TIDAK PERNAH disimpan di sini (A5 T-7).
 *  - Gagal baca/tulis TIDAK PERNAH menghapus data diam-diam dan tidak
 *    mengarang pengiriman: `loadQueue` mengembalikan [] bila gagal dibuka/
 *    dibaca (data tetap utuh di IndexedDB), `saveQueue` menolak (reject)
 *    bila tulis gagal supaya pemanggil tahu tulis tidak terjadi.
 */

const DB_NAME_PREFIX = "kadesa_local_";
const STORE_NAME = "sync_outbox";
const DB_VERSION = 1;

/** Pola workspace id yang diizinkan di nama database (UUID dari server). */
const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9-]{1,128}$/;

export function enqueue(
  queue: QueuedMutation[],
  kind: QueuedMutationKind,
  payload: Record<string, unknown>,
): QueuedMutation[] {
  const item: QueuedMutation = {
    id: crypto.randomUUID(),
    kind,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  return [...queue, item];
}

export function dequeue(queue: QueuedMutation[], id: string): QueuedMutation[] {
  return queue.filter((item) => item.id !== id);
}

export function markAttempt(
  queue: QueuedMutation[],
  id: string,
): QueuedMutation[] {
  return queue.map((item) =>
    item.id === id ? { ...item, attempts: item.attempts + 1 } : item,
  );
}

/** Nama database IndexedDB untuk satu workspace. */
export function dbNameForWorkspace(workspaceId: string): string {
  return `${DB_NAME_PREFIX}${workspaceId}`;
}

function assertValidWorkspaceId(workspaceId: string): void {
  if (
    typeof workspaceId !== "string" ||
    !WORKSPACE_ID_PATTERN.test(workspaceId)
  ) {
    throw new TypeError(
      "workspaceId tidak valid untuk antrean offline (harus id workspace dari sesi).",
    );
  }
}

/**
 * Workspace terakhir yang dibuka — flag kecil non-data di localStorage
 * (diizinkan ADR 0010 §1; BUKAN isi data, token, atau peran). Dipakai
 * hook status sinkron bila workspace id belum disuplai lewat prop/context.
 */
export function getLastWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_WORKSPACE_ID_KEY);
    if (!raw) return null;
    assertValidWorkspaceId(raw);
    return raw;
  } catch {
    return null;
  }
}

function openQueueDb(workspaceId: string): Promise<IDBDatabase> {
  assertValidWorkspaceId(workspaceId);
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB tidak tersedia di perangkat ini."));
      return;
    }
    const request = indexedDB.open(
      dbNameForWorkspace(workspaceId),
      DB_VERSION,
    );
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ?? new Error("Gagal membuka antrean offline."),
      );
    request.onblocked = () =>
      reject(
        new Error(
          "Antrean offline diblokir (tab lain masih memakai database).",
        ),
      );
  });
}

/**
 * Baca antrean workspace dari IndexedDB (client-only), urutan FIFO
 * (createdAt menaik). Gagal buka/baca → [] (data TIDAK dihapus).
 */
export async function loadQueue(
  workspaceId: string,
): Promise<QueuedMutation[]> {
  let db: IDBDatabase;
  try {
    assertValidWorkspaceId(workspaceId);
    db = await openQueueDb(workspaceId);
  } catch {
    return [];
  }
  try {
    const items = await new Promise<QueuedMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).getAll();
      request.onsuccess = () =>
        resolve(
          Array.isArray(request.result)
            ? (request.result as QueuedMutation[])
            : [],
        );
      request.onerror = () =>
        reject(request.error ?? new Error("Gagal membaca antrean offline."));
    });
    return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  } finally {
    db.close();
  }
}

/**
 * Simpan antrean workspace ke IndexedDB (client-only) dalam satu
 * transaksi atomik. Gagal tulis → Promise ditolak (bukan hilang diam-diam).
 */
export async function saveQueue(
  workspaceId: string,
  queue: QueuedMutation[],
): Promise<void> {
  assertValidWorkspaceId(workspaceId);
  const db = await openQueueDb(workspaceId);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of queue) store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Gagal menyimpan antrean offline."));
      tx.onabort = () =>
        reject(
          tx.error ?? new Error("Transaksi antrean offline dibatalkan."),
        );
    });
  } finally {
    db.close();
  }
}

/**
 * Hapus salinan lokal satu workspace (dipanggil saat logout/ganti akun —
 * ADR 0010 §9). Menghapus database IndexedDB workspace itu; bila flag
 * workspace-terakhir menunjuk workspace ini, flag ikut dihapus.
 * Token tidak pernah tersimpan di sini, jadi tidak ada token yang dibersihkan.
 */
export async function clearLocalData(workspaceId: string): Promise<void> {
  assertValidWorkspaceId(workspaceId);
  if (typeof indexedDB !== "undefined") {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(
        dbNameForWorkspace(workspaceId),
      );
      request.onsuccess = () => resolve();
      request.onerror = () =>
        reject(request.error ?? new Error("Gagal menghapus salinan lokal."));
      request.onblocked = () =>
        reject(
          new Error(
            "Hapus salinan lokal diblokir (tab lain masih memakai database).",
          ),
        );
    });
  }
  try {
    if (
      typeof window !== "undefined" &&
      window.localStorage.getItem(LAST_WORKSPACE_ID_KEY) === workspaceId
    ) {
      window.localStorage.removeItem(LAST_WORKSPACE_ID_KEY);
    }
  } catch {
    // Flag gagal dihapus: bukan data pengguna, abaikan.
  }
}
