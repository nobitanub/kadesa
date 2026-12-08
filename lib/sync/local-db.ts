import {
  MIRROR_STORE,
  SYNC_STATE_STORE,
  MEMBERS_CACHE_STORE,
  openLocalDb,
} from "./queue";
import type { LocalMirrorRow, SyncStateRow } from "./types";

/**
 * CRUD store mirror + sync_state + members_cache (protokol §1, Gate 3).
 * Satu-satunya modul yang membuka IndexedDB selain `queue.ts`.
 * Mirror TIDAK PERNAH menyimpan token/sesi, isi file dokumen, data
 * billing/finansial, audit log, atau kontak warga.
 */

function txPromise<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = run(tx.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Gagal mengakses penyimpanan lokal."));
    tx.onerror = () =>
      reject(tx.error ?? new Error("Transaksi lokal gagal."));
  });
}

export async function loadMirrorStore(
  workspaceId: string,
): Promise<LocalMirrorRow[]> {
  const db = await openLocalDb(workspaceId);
  try {
    const rows = await txPromise<LocalMirrorRow[]>(
      db,
      MIRROR_STORE,
      "readonly",
      (store) => store.getAll(),
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function saveMirrorRow(
  workspaceId: string,
  row: LocalMirrorRow,
): Promise<void> {
  const db = await openLocalDb(workspaceId);
  try {
    await txPromise(db, MIRROR_STORE, "readwrite", (store) => store.put(row));
  } finally {
    db.close();
  }
}

export async function deleteMirrorRow(
  workspaceId: string,
  id: string,
): Promise<void> {
  const db = await openLocalDb(workspaceId);
  try {
    await txPromise(db, MIRROR_STORE, "readwrite", (store) => store.delete(id));
  } finally {
    db.close();
  }
}

export async function loadSyncState(
  workspaceId: string,
): Promise<SyncStateRow | null> {
  const db = await openLocalDb(workspaceId);
  try {
    const row = await txPromise<SyncStateRow | undefined>(
      db,
      SYNC_STATE_STORE,
      "readonly",
      (store) => store.get(workspaceId),
    );
    return row ?? null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function saveSyncState(
  workspaceId: string,
  state: SyncStateRow,
): Promise<void> {
  const db = await openLocalDb(workspaceId);
  try {
    await txPromise(db, SYNC_STATE_STORE, "readwrite", (store) =>
      store.put(state),
    );
  } finally {
    db.close();
  }
}

export interface MemberCacheRow {
  userId: string;
  displayName: string | null;
  role: string;
}

export async function saveMembersCache(
  workspaceId: string,
  members: MemberCacheRow[],
): Promise<void> {
  const db = await openLocalDb(workspaceId);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEMBERS_CACHE_STORE, "readwrite");
      const store = tx.objectStore(MEMBERS_CACHE_STORE);
      store.clear();
      for (const m of members) store.put(m);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Gagal menyimpan cache anggota."));
    });
  } finally {
    db.close();
  }
}

export async function loadMembersCache(
  workspaceId: string,
): Promise<MemberCacheRow[]> {
  const db = await openLocalDb(workspaceId);
  try {
    const rows = await txPromise<MemberCacheRow[]>(
      db,
      MEMBERS_CACHE_STORE,
      "readonly",
      (store) => store.getAll(),
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  } finally {
    db.close();
  }
}
