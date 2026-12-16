import { MIGRATIONS } from '@kith/content';
import {
  deserialiseWorld,
  serialiseWorld,
  type Registry,
  type World,
} from '@kith/engine';

/**
 * Where the browser keeps the player's one garden between visits. Nothing
 * here reaches the server; a later sync phase swaps the implementation.
 */
export interface WorldStore {
  /** The saved garden, or `undefined` when none; rejects when unreadable. */
  load(): Promise<World | undefined>;
  save(world: World): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'kith-next';
const STORE_NAME = 'worlds';
const WORLD_KEY = 'garden';
/** Apart from the v2.2 prototype's `kith.world.v1` on the same origin. */
export const STORAGE_KEY = 'kith.next.world.v1';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** Runs `use` in one transaction and resolves with its result once it commits. */
function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const tx = db.transaction(STORE_NAME, mode);
  const result = request(use(tx.objectStore(STORE_NAME)));
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return Promise.all([result, done]).then(([value]) => value);
}

export class IndexedDbWorldStore implements WorldStore {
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

  async load(): Promise<World | undefined> {
    const json = await transact<string | undefined>(this.db, 'readonly', (s) =>
      s.get(WORLD_KEY),
    );
    if (json === undefined) return undefined;
    return deserialiseWorld(json, this.registry, MIGRATIONS);
  }

  async save(world: World): Promise<void> {
    await transact(this.db, 'readwrite', (s) =>
      s.put(serialiseWorld(world), WORLD_KEY),
    );
  }

  async clear(): Promise<void> {
    await transact(this.db, 'readwrite', (s) => s.delete(WORLD_KEY));
  }
}

export class LocalStorageWorldStore implements WorldStore {
  constructor(
    private readonly storage: Storage,
    private readonly registry: Registry,
  ) {}

  async load(): Promise<World | undefined> {
    const json = this.storage.getItem(STORAGE_KEY);
    if (json === null) return undefined;
    return deserialiseWorld(json, this.registry, MIGRATIONS);
  }

  async save(world: World): Promise<void> {
    this.storage.setItem(STORAGE_KEY, serialiseWorld(world));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(STORAGE_KEY);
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
