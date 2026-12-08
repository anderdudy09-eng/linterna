import { diskRevOf } from "./persist";

const DB_NAME = "linterna";
const STORE = "kv";

let dbPromise: Promise<IDBDatabase> | null = null;
const memory = new Map<string, unknown>();
let memoryOnly = false;

function openDb(): Promise<IDBDatabase> {
  if (memoryOnly) return Promise.reject(new Error("memory"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Falha ao abrir o armazenamento"));
    });
  }
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  if (memoryOnly) return memory.get(key) as T | undefined;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    memoryOnly = true;
    return memory.get(key) as T | undefined;
  }
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  if (memoryOnly) {
    memory.set(key, value);
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("gravação abortada"));
    });
  } catch (error) {
    memoryOnly = true;
    memory.set(key, value);
    throw error;
  }
}

export async function idbDel(key: string): Promise<void> {
  if (memoryOnly) {
    memory.delete(key);
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    memory.delete(key);
  }
}

export function isMemoryOnly(): boolean {
  return memoryOnly;
}

export function markMemoryOnly(): void {
  memoryOnly = true;
}

export async function idbKeys(): Promise<string[]> {
  if (memoryOnly) return [...memory.keys()];
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys();
      req.onsuccess = () => resolve((req.result as IDBValidKey[]).map((key) => String(key)));
      req.onerror = () => reject(req.error);
    });
  } catch {
    memoryOnly = true;
    return [...memory.keys()];
  }
}

/** Grava só se a rev no disco ainda é a desta aba. */
export async function idbCas(key: string, expectedRev: number, value: unknown): Promise<"ok" | "conflict"> {
  if (memoryOnly) {
    if (memory.has(key)) {
      if (diskRevOf(memory.get(key)) !== expectedRev) return "conflict";
    } else if (expectedRev !== 0) return "conflict";
    memory.set(key, value);
    return "ok";
  }
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.get(key);
      let conflict = false;
      req.onsuccess = () => {
        const current = req.result as unknown;
        const exists = current !== undefined;
        if (exists && diskRevOf(current) !== expectedRev) {
          conflict = true;
          return;
        }
        if (!exists && expectedRev !== 0) {
          conflict = true;
          return;
        }
        store.put(value, key);
      };
      tx.oncomplete = () => resolve(conflict ? "conflict" : "ok");
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("gravação abortada"));
    });
  } catch (error) {
    memoryOnly = true;
    memory.set(key, value);
    throw error;
  }
}

export async function requestKeep(): Promise<void> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) await navigator.storage.persist();
  } catch {
    return;
  }
}

export async function storageRoom(): Promise<{ used: number; quota: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  try {
    const estimate = await navigator.storage.estimate();
    return { used: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
  } catch {
    return null;
  }
}
