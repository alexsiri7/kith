import { MIGRATIONS } from '@kith/content';
import {
  deserialiseWorld,
  serialiseWorld,
  type Registry,
  type World,
} from '@kith/engine';

export interface SavedWorld {
  readonly world: World;
  /** Wall-clock ms when this was saved; `undefined` for saves from before this existed. */
  readonly lastSeenMs: number | undefined;
}

/**
 * Where the browser keeps the player's one garden between visits. Nothing
 * here reaches the server; a later sync phase swaps the implementation.
 */
export interface WorldStore {
  /** The saved garden, or `undefined` when none; rejects when unreadable. */
  load(): Promise<SavedWorld | undefined>;
  save(world: World, lastSeenMs: number): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'kith-next';
const STORE_NAME = 'worlds';
const WORLD_KEY = 'garden';
/** A key next to `WORLD_KEY`, not inside the saved world: see requirement 001 on determinism. */
const LAST_SEEN_KEY = 'lastSeen';
/** Apart from the v2.2 prototype's `kith.world.v1` on the same origin. */
export const STORAGE_KEY = 'kith.next.world.v1';
/** The localStorage sibling of `STORAGE_KEY` holding `LAST_SEEN_KEY`'s value. */
export const LAST_SEEN_STORAGE_KEY = 'kith.next.lastSeen.v1';
/** The v2.2 prototype, still served on this origin, keeps playing from it. */
export const PROTOTYPE_KEY = 'kith.world.v1';
/** Set once the prototype's garden has been copied in. */
export const IMPORTED_KEY = 'kith.next.imported.v1';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** Runs `use` in one transaction and resolves with its results once it commits. */
function transact<T extends readonly unknown[]>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => { [K in keyof T]: IDBRequest<T[K]> },
): Promise<T> {
  const tx = db.transaction(STORE_NAME, mode);
  const requests = use(
    tx.objectStore(STORE_NAME),
  ) as readonly IDBRequest<unknown>[];
  const results = Promise.all(
    requests.map((r) => request(r)),
  ) as unknown as Promise<T>;
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return Promise.all([results, done]).then(([value]) => value);
}

class IndexedDbWorldStore implements WorldStore {
  private constructor(
    private readonly db: IDBDatabase,
    private readonly registry: Registry,
  ) {}

  static async open(
    factory: IDBFactory,
    registry: Registry,
  ): Promise<IndexedDbWorldStore> {
    const opening = factory.open(DB_NAME, 1);
    opening.onupgradeneeded = () =>
      opening.result.createObjectStore(STORE_NAME);
    return new IndexedDbWorldStore(await request(opening), registry);
  }

  async load(): Promise<SavedWorld | undefined> {
    const [json, lastSeenMs] = await transact<
      [string | undefined, number | undefined]
    >(this.db, 'readonly', (s) => [s.get(WORLD_KEY), s.get(LAST_SEEN_KEY)]);
    if (json === undefined) return undefined;
    return {
      world: deserialiseWorld(json, this.registry, MIGRATIONS),
      lastSeenMs,
    };
  }

  async save(world: World, lastSeenMs: number): Promise<void> {
    await transact(this.db, 'readwrite', (s) => [
      s.put(serialiseWorld(world), WORLD_KEY),
      s.put(lastSeenMs, LAST_SEEN_KEY),
    ]);
  }

  async clear(): Promise<void> {
    await transact(this.db, 'readwrite', (s) => [
      s.delete(WORLD_KEY),
      s.delete(LAST_SEEN_KEY),
    ]);
  }
}

class LocalStorageWorldStore implements WorldStore {
  constructor(
    private readonly storage: Storage,
    private readonly registry: Registry,
  ) {}

  async load(): Promise<SavedWorld | undefined> {
    const json = this.storage.getItem(STORAGE_KEY);
    if (json === null) return undefined;
    const lastSeen = this.storage.getItem(LAST_SEEN_STORAGE_KEY);
    return {
      world: deserialiseWorld(json, this.registry, MIGRATIONS),
      lastSeenMs: lastSeen === null ? undefined : Number(lastSeen),
    };
  }

  async save(world: World, lastSeenMs: number): Promise<void> {
    // Written first: if the world write then fails (e.g. quota), the stored
    // world stays paired with an old lastSeenMs, undercounting the next
    // catch-up rather than replaying an already-lived stretch twice.
    this.storage.setItem(LAST_SEEN_STORAGE_KEY, String(lastSeenMs));
    this.storage.setItem(STORAGE_KEY, serialiseWorld(world));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(STORAGE_KEY);
    this.storage.removeItem(LAST_SEEN_STORAGE_KEY);
  }
}

export interface StorageEnv {
  readonly indexedDB: IDBFactory | undefined;
  /** Reading `window.localStorage` throws where the browser blocks storage. */
  readonly localStorage: () => Storage;
}

/**
 * IndexedDB when the browser has it and lets it open, else `localStorage`,
 * else `null`: the garden plays but isn't kept.
 */
export async function openWorldStore(
  env: StorageEnv,
  registry: Registry,
): Promise<WorldStore | null> {
  if (env.indexedDB !== undefined) {
    try {
      return await IndexedDbWorldStore.open(env.indexedDB, registry);
    } catch {
      // Private modes may refuse IndexedDB yet allow localStorage.
    }
  }
  try {
    return new LocalStorageWorldStore(env.localStorage(), registry);
  } catch {
    return null;
  }
}

/**
 * The saved garden, else the v2.2 prototype's garden on this origin copied
 * into `store`. The copy happens once: starting over never brings it back.
 */
export async function restoreWorld(
  store: WorldStore,
  env: StorageEnv,
  registry: Registry,
  nowMs: number,
): Promise<SavedWorld | undefined> {
  const saved = await store.load();
  if (saved !== undefined) return saved;
  let storage: Storage;
  try {
    storage = env.localStorage();
  } catch {
    return undefined;
  }
  const json = storage.getItem(PROTOTYPE_KEY);
  if (json === null || storage.getItem(IMPORTED_KEY) !== null) return undefined;
  const world = deserialiseWorld(json, registry, MIGRATIONS);
  await store.save(world, nowMs);
  try {
    storage.setItem(IMPORTED_KEY, '1');
  } catch (e) {
    // The garden is already saved; losing it over the marker would be worse
    // than importing again after a later start over.
    console.error('Kith could not mark the prototype garden as imported', e);
  }
  return { world, lastSeenMs: nowMs };
}
