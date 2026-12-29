import { MALAYSIA_EMERGENCY_CONTACTS } from "../constants";
import type {
  CachedZoneSnapshot,
  EmergencyContact,
  PendingQueueItem,
} from "../types";

const DB_NAME = "aras-air-offline-v1";
const DB_VERSION = 1;

export const STORE_PENDING_QUEUE = "pending_queue";
export const STORE_CACHED_ZONES = "cached_zones";
export const STORE_EMERGENCY_CACHE = "emergency_cache";

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable in this environment."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PENDING_QUEUE)) {
        const q = db.createObjectStore(STORE_PENDING_QUEUE, { keyPath: "id" });
        q.createIndex("by_idempotency", "idempotencyKey", { unique: true });
        q.createIndex("by_status", "status", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CACHED_ZONES)) {
        db.createObjectStore(STORE_CACHED_ZONES, { keyPath: "slug" });
      }
      if (!db.objectStoreNames.contains(STORE_EMERGENCY_CACHE)) {
        db.createObjectStore(STORE_EMERGENCY_CACHE, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
}

function txDone<T>(tx: IDBTransaction, value: T): Promise<T> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

export async function enqueuePendingAction(item: PendingQueueItem): Promise<PendingQueueItem> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_PENDING_QUEUE, "readwrite");
  const store = tx.objectStore(STORE_PENDING_QUEUE);
  const idx = store.index("by_idempotency");

  const existing = await new Promise<PendingQueueItem | undefined>((resolve, reject) => {
    const req = idx.get(item.idempotencyKey);
    req.onsuccess = () => resolve(req.result as PendingQueueItem | undefined);
    req.onerror = () => reject(req.error);
  });

  if (existing) {
    db.close();
    return existing;
  }

  store.put(item);
  await txDone(tx, item);
  db.close();
  return item;
}

export async function listPendingActions(): Promise<PendingQueueItem[]> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_PENDING_QUEUE, "readonly");
    const store = tx.objectStore(STORE_PENDING_QUEUE);
    const items = await new Promise<PendingQueueItem[]>((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as PendingQueueItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  } catch {
    return [];
  }
}

// Compare and change in one transaction so a stale tab cannot restore a removed entry.
export async function changePendingAction(
  expected: PendingQueueItem,
  replacement: PendingQueueItem | null,
): Promise<boolean> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_PENDING_QUEUE, "readwrite");
  const store = tx.objectStore(STORE_PENDING_QUEUE);
  const request = store.get(expected.id);
  let changed = false;
  request.onsuccess = () => {
    const current = request.result as PendingQueueItem | undefined;
    if (!current || current.createdAt !== expected.createdAt || current.attempts !== expected.attempts
      || current.status !== expected.status || current.lastError !== expected.lastError) return;

    if (replacement?.id !== expected.id) store.delete(expected.id);
    if (replacement) store.put(replacement);
    changed = true;
  };
  try {
    await txDone(tx, undefined);
    return changed;
  } finally {
    db.close();
  }
}

export async function saveZoneSnapshot(snapshot: CachedZoneSnapshot): Promise<void> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_CACHED_ZONES, "readwrite");
  tx.objectStore(STORE_CACHED_ZONES).put(snapshot);
  await txDone(tx, undefined);
  db.close();
}

export async function getZoneSnapshot(slug: string): Promise<CachedZoneSnapshot | null> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_CACHED_ZONES, "readonly");
    const result = await new Promise<CachedZoneSnapshot | undefined>((resolve, reject) => {
      const req = tx.objectStore(STORE_CACHED_ZONES).get(slug);
      req.onsuccess = () => resolve(req.result as CachedZoneSnapshot | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result ?? null;
  } catch {
    return null;
  }
}

export async function listZoneSnapshots(): Promise<CachedZoneSnapshot[]> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_CACHED_ZONES, "readonly");
    const items = await new Promise<CachedZoneSnapshot[]>((resolve, reject) => {
      const req = tx.objectStore(STORE_CACHED_ZONES).getAll();
      req.onsuccess = () => resolve((req.result as CachedZoneSnapshot[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
  } catch {
    return [];
  }
}

export async function deleteZoneSnapshot(slug: string): Promise<void> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_CACHED_ZONES, "readwrite");
  tx.objectStore(STORE_CACHED_ZONES).delete(slug);
  await txDone(tx, undefined);
  db.close();
}

export async function seedEmergencyContactsCache(): Promise<EmergencyContact[]> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_EMERGENCY_CACHE, "readwrite");
    const store = tx.objectStore(STORE_EMERGENCY_CACHE);
    for (const contact of MALAYSIA_EMERGENCY_CONTACTS) {
      store.put(contact);
    }
    await txDone(tx, undefined);
    db.close();
  } catch {
    // Non-fatal fallback to static bundle contacts.
  }
  return MALAYSIA_EMERGENCY_CONTACTS;
}

export async function getCachedEmergencyContacts(): Promise<EmergencyContact[]> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_EMERGENCY_CACHE, "readonly");
    const items = await new Promise<EmergencyContact[]>((resolve, reject) => {
      const req = tx.objectStore(STORE_EMERGENCY_CACHE).getAll();
      req.onsuccess = () => resolve((req.result as EmergencyContact[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    // Older builds cached individual cards for agencies that share the 999 call button.
    const contacts = items.filter((item) => item.id !== "bomba" && item.id !== "pdrm");
    return contacts.length > 0
      ? contacts.map((item) => MALAYSIA_EMERGENCY_CONTACTS.find((contact) => contact.id === item.id) ?? item)
      : MALAYSIA_EMERGENCY_CONTACTS;
  } catch {
    return MALAYSIA_EMERGENCY_CONTACTS;
  }
}

export function getOrCreateClientToken(): string {
  if (typeof window === "undefined") return "ssr";
  const key = "aras_air_client_token";
  try {
    let val = window.localStorage.getItem(key);
    if (!val) {
      val =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(key, val);
    }
    return val;
  } catch {
    return "anon-ephemeral";
  }
}
