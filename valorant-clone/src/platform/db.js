// Lightweight offline-first IndexedDB wrapper with QuotaExceededError recovery.
const DB_NAME = 'valorant-clone-db';
const DB_VERSION = 1;
const STORES = ['kv', 'outbox', 'matches'];

let dbPromise = null;
const memFallback = new Map();

function isQuotaError(err) {
  return Boolean(err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014));
}

export function openDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('matches')) db.createObjectStore('matches', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function txRun(db, storeName, mode, fn) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    } catch (e) {
      reject(e);
    }
  });
}

export async function kvGet(key) {
  const db = await openDb();
  if (!db) return memFallback.get(key) ?? null;
  try {
    const val = await txRun(db, 'kv', 'readonly', (s) => s.get(key));
    return val === undefined ? null : val;
  } catch {
    return memFallback.get(key) ?? null;
  }
}

export async function kvSet(key, value) {
  memFallback.set(key, value);
  const db = await openDb();
  if (!db) return false;
  try {
    await txRun(db, 'kv', 'readwrite', (s) => s.put(value, key));
    return true;
  } catch (err) {
    if (isQuotaError(err)) {
      await pruneLocalMatches(10);
      try {
        await txRun(db, 'kv', 'readwrite', (s) => s.put(value, key));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

export async function saveLocalMatch(matchRecord) {
  const db = await openDb();
  if (!db) return false;
  try {
    await txRun(db, 'matches', 'readwrite', (s) => s.put(matchRecord));
    return true;
  } catch (err) {
    if (isQuotaError(err)) {
      await pruneLocalMatches(5);
    }
    return false;
  }
}

export async function pruneLocalMatches(keepLatest = 20) {
  const db = await openDb();
  if (!db) return;
  try {
    const all = await txRun(db, 'matches', 'readonly', (s) => s.getAll());
    if (!Array.isArray(all) || all.length <= keepLatest) return;
    all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const toDelete = all.slice(keepLatest);
    await new Promise((resolve) => {
      const tx = db.transaction('matches', 'readwrite');
      const store = tx.objectStore('matches');
      for (const item of toDelete) store.delete(item.id);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  } catch { /* ignore */ }
}

export async function enqueueOutbox(item) {
  const entry = {
    id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    kind: item.kind,
    payload: item.payload,
    attempts: 0,
    createdAt: Date.now(),
  };
  const db = await openDb();
  if (!db) {
    const q = memFallback.get('__outbox__') || [];
    q.push(entry);
    memFallback.set('__outbox__', q);
    return entry;
  }
  try {
    await txRun(db, 'outbox', 'readwrite', (s) => s.put(entry));
    return entry;
  } catch (err) {
    if (isQuotaError(err)) {
      await pruneLocalMatches(5);
      try {
        await txRun(db, 'outbox', 'readwrite', (s) => s.put(entry));
        return entry;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function listOutbox() {
  const db = await openDb();
  if (!db) return [...(memFallback.get('__outbox__') || [])];
  try {
    const all = await txRun(db, 'outbox', 'readonly', (s) => s.getAll());
    return Array.isArray(all) ? all.sort((a, b) => a.createdAt - b.createdAt) : [];
  } catch {
    return [];
  }
}

export async function removeOutbox(id) {
  const db = await openDb();
  if (!db) {
    const q = (memFallback.get('__outbox__') || []).filter((x) => x.id !== id);
    memFallback.set('__outbox__', q);
    return;
  }
  try {
    await txRun(db, 'outbox', 'readwrite', (s) => s.delete(id));
  } catch { /* ignore */ }
}

export async function bumpOutboxAttempt(item) {
  const updated = { ...item, attempts: (item.attempts || 0) + 1, lastAttemptAt: Date.now() };
  const db = await openDb();
  if (!db) return;
  try {
    await txRun(db, 'outbox', 'readwrite', (s) => s.put(updated));
  } catch { /* ignore */ }
}

export const DB_STORES = STORES;
