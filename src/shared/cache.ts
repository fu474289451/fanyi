import type { ProviderId, TranslationScene } from './types';

const DB_NAME = 'qingyi_cache_v1';
const DB_VERSION = 1;
const STORE_TRANSLATIONS = 'translations';
const STORE_CONTEXTS = 'contexts';
const TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_TRANSLATION_ENTRIES = 5000;
const MAX_CONTEXT_ENTRIES = 500;

interface CacheEntry {
  key: string;
  value: string;
  createdAt: number;
}

const memoryTranslations = new Map<string, CacheEntry>();
const memoryContexts = new Map<string, CacheEntry>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDB(): Promise<IDBDatabase | null> {
  if (!hasIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TRANSLATIONS)) {
          const s = db.createObjectStore(STORE_TRANSLATIONS, { keyPath: 'key' });
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains(STORE_CONTEXTS)) {
          const s = db.createObjectStore(STORE_CONTEXTS, { keyPath: 'key' });
          s.createIndex('createdAt', 'createdAt');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

/** Fast deterministic 64-bit-ish hex hash for cache keys. */
export function hashString(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

const PROMPT_VERSION = 'v2';

export function makeTranslationCacheKey(params: {
  provider: ProviderId;
  model: string;
  style: string;
  highlightKeyPoints: boolean;
  targetLang: string;
  scene: TranslationScene;
  text: string;
}): string {
  const payload = [
    PROMPT_VERSION,
    params.provider,
    params.provider === 'openai-compat' ? params.model : 'gtx',
    params.provider === 'openai-compat' ? params.style : 'plain',
    params.highlightKeyPoints && params.provider === 'openai-compat' && params.scene === 'article' ? 'hl1' : 'hl0',
    params.targetLang,
    params.scene,
    params.text.trim(),
  ].join('|');
  return `t_${hashString(payload)}_${payload.length}`;
}

export function makeContextCacheKey(params: {
  urlOrId: string;
  targetLang: string;
  scene: TranslationScene;
  model: string;
}): string {
  const payload = `${PROMPT_VERSION}|${params.scene}|${params.targetLang}|${params.model}|${params.urlOrId}`;
  return `c_${hashString(payload)}`;
}

async function getEntry(storeName: string, key: string): Promise<string | null> {
  const mem = storeName === STORE_TRANSLATIONS ? memoryTranslations : memoryContexts;
  const db = await openDB();
  if (!db) {
    const item = mem.get(key);
    if (!item) return null;
    if (Date.now() - item.createdAt > TTL_MS) {
      mem.delete(key);
      return null;
    }
    return item.value;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        const entry = req.result as CacheEntry | undefined;
        if (!entry) return resolve(null);
        if (Date.now() - entry.createdAt > TTL_MS) {
          void deleteEntry(storeName, key);
          return resolve(null);
        }
        resolve(entry.value);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function deleteEntry(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  try {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
  } catch {
    // ignore
  }
}

async function setEntry(storeName: string, key: string, value: string, maxEntries: number): Promise<void> {
  const mem = storeName === STORE_TRANSLATIONS ? memoryTranslations : memoryContexts;
  const entry: CacheEntry = { key, value, createdAt: Date.now() };
  const db = await openDB();
  if (!db) {
    mem.set(key, entry);
    if (mem.size > maxEntries) {
      const oldest = mem.keys().next().value;
      if (oldest) mem.delete(oldest);
    }
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(entry);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - maxEntries;
        if (excess > 0) {
          const index = store.index('createdAt');
          let removed = 0;
          const cursorReq = index.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor && removed < excess + 50) {
              cursor.delete();
              removed++;
              cursor.continue();
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function getCachedTranslation(key: string): Promise<string | null> {
  return getEntry(STORE_TRANSLATIONS, key);
}

export function setCachedTranslation(key: string, value: string): Promise<void> {
  return setEntry(STORE_TRANSLATIONS, key, value, MAX_TRANSLATION_ENTRIES);
}

export function getCachedContext(key: string): Promise<string | null> {
  return getEntry(STORE_CONTEXTS, key);
}

export function setCachedContext(key: string, value: string): Promise<void> {
  return setEntry(STORE_CONTEXTS, key, value, MAX_CONTEXT_ENTRIES);
}

export async function getCacheStats(): Promise<{ translations: number; contexts: number }> {
  const db = await openDB();
  if (!db) {
    return { translations: memoryTranslations.size, contexts: memoryContexts.size };
  }

  const countStore = (name: string) =>
    new Promise<number>((resolve) => {
      try {
        const tx = db.transaction(name, 'readonly');
        const req = tx.objectStore(name).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(0);
      } catch {
        resolve(0);
      }
    });

  const [translations, contexts] = await Promise.all([
    countStore(STORE_TRANSLATIONS),
    countStore(STORE_CONTEXTS),
  ]);
  return { translations, contexts };
}

export async function clearAllCache(): Promise<void> {
  memoryTranslations.clear();
  memoryContexts.clear();
  const db = await openDB();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_TRANSLATIONS, STORE_CONTEXTS], 'readwrite');
      tx.objectStore(STORE_TRANSLATIONS).clear();
      tx.objectStore(STORE_CONTEXTS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
