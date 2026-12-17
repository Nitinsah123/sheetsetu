import { LastSubmittedRequest, QueuedOfflineItem } from '../types/relief';

const DB_NAME = 'sheetsetu_offline_db';
const DB_VERSION = 1;
const QUEUE_STORE = 'offline_queue';
const META_STORE = 'meta';

const LS_QUEUE_KEY = 'sheetsetu_offline_queue_v1';
const LS_LAST_KEY = 'sheetsetu_last_submitted_v1';

export type StorageBackendKind = 'IndexedDB' | 'localStorage';

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB not supported'));
      return;
    }

    const req = window.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: 'idempotencyKey' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function readLocalStorageQueue(): QueuedOfflineItem[] {
  try {
    const raw = window.localStorage.getItem(LS_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedOfflineItem[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStorageQueue(items: QueuedOfflineItem[]): void {
  try {
    window.localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in restricted mode
  }
}

export async function loadOfflineQueue(): Promise<{
  items: QueuedOfflineItem[];
  backend: StorageBackendKind;
}> {
  try {
    const db = await openIndexedDb();
    const items = await new Promise<QueuedOfflineItem[]>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readonly');
      const store = tx.objectStore(QUEUE_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as QueuedOfflineItem[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { items, backend: 'IndexedDB' };
  } catch {
    const items = readLocalStorageQueue().sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    return { items, backend: 'localStorage' };
  }
}

export async function upsertQueueItem(item: QueuedOfflineItem): Promise<StorageBackendKind> {
  // Mirror into localStorage as durable safety fallback
  const lsItems = readLocalStorageQueue();
  const idx = lsItems.findIndex((i) => i.idempotencyKey === item.idempotencyKey);
  if (idx >= 0) {
    lsItems[idx] = item;
  } else {
    lsItems.unshift(item);
  }
  writeLocalStorageQueue(lsItems);

  try {
    const db = await openIndexedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return 'IndexedDB';
  } catch {
    return 'localStorage';
  }
}

export async function clearAllOfflineQueue(): Promise<void> {
  writeLocalStorageQueue([]);
  try {
    const db = await openIndexedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback already cleared
  }
}

export async function saveLastSubmittedRequest(
  entry: LastSubmittedRequest
): Promise<void> {
  try {
    window.localStorage.setItem(LS_LAST_KEY, JSON.stringify(entry));
  } catch {
    // ignore
  }

  try {
    const db = await openIndexedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put({ key: 'lastSubmitted', value: entry });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // localStorage copy remains intact
  }
}

export async function loadLastSubmittedRequest(): Promise<LastSubmittedRequest | null> {
  try {
    const db = await openIndexedDb();
    const result = await new Promise<LastSubmittedRequest | null>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).get('lastSubmitted');
      req.onsuccess = () => {
        const record = req.result as { key: string; value: LastSubmittedRequest } | undefined;
        resolve(record?.value ?? null);
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (result) return result;
  } catch {
    // fallback to localStorage
  }

  try {
    const raw = window.localStorage.getItem(LS_LAST_KEY);
    return raw ? (JSON.parse(raw) as LastSubmittedRequest) : null;
  } catch {
    return null;
  }
}
