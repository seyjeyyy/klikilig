"use client";
/** "My Strips": saved on this device only (IndexedDB). Never synced to the account. */
export type SavedStrip = { id: string; title: string; createdAt: number; strip: Blob; postcard: Blob | null };

const DB = "klikilig";
const STORE = "strips";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" }).createIndex("createdAt", "createdAt");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

export const stripsDb = {
  list: async (): Promise<SavedStrip[]> => (await tx<SavedStrip[]>("readonly", (s) => s.getAll())).sort((a, b) => b.createdAt - a.createdAt),
  save: (s: SavedStrip) => tx("readwrite", (st) => st.put(s)),
  remove: (id: string) => tx("readwrite", (st) => st.delete(id)),
};

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
