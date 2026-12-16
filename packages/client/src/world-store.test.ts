import { registry } from '@kith/content';
import { addCoins } from '@kith/engine';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { fixture } from './fixture-worlds.js';
import { openWorldStore, STORAGE_KEY, type StorageEnv } from './world-store.js';

const WORLD = fixture();

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

/** A browser whose IndexedDB refuses to open, as some private modes do. */
const refusing = {
  open() {
    const opening: Partial<IDBOpenDBRequest> = {};
    setTimeout(() => {
      Object.assign(opening, {
        error: new DOMException('refused', 'InvalidStateError'),
      });
      opening.onerror?.call(opening as IDBOpenDBRequest, new Event('error'));
    });
    return opening;
  },
} as unknown as IDBFactory;

function browser(indexedDB: IDBFactory | undefined) {
  const storage = new MemoryStorage();
  const env: StorageEnv = { indexedDB, localStorage: () => storage };
  return { env, storage };
}

async function opened(env: StorageEnv) {
  const store = await openWorldStore(env, registry);
  if (store === null) throw new Error('expected a store');
  return store;
}

describe('openWorldStore with IndexedDB', () => {
  it('restores the saved world after a reload', async () => {
    const { env, storage } = browser(new IDBFactory());
    await (await opened(env)).save(WORLD);

    expect(await (await opened(env)).load()).toEqual(WORLD);
    expect(storage.length).toBe(0);
  });

  it('has nothing to restore before the first save', async () => {
    const { env } = browser(new IDBFactory());
    expect(await (await opened(env)).load()).toBeUndefined();
  });

  it('forgets the world on start over', async () => {
    const { env } = browser(new IDBFactory());
    const store = await opened(env);
    await store.save(WORLD);
    await store.clear();

    expect(await (await opened(env)).load()).toBeUndefined();
  });

  it('keeps the latest of two saves still in flight', async () => {
    const { env } = browser(new IDBFactory());
    const store = await opened(env);
    const later = addCoins(WORLD, 7);
    await Promise.all([store.save(WORLD), store.save(later)]);

    expect(await (await opened(env)).load()).toEqual(later);
  });
});

describe('openWorldStore falling back to localStorage', () => {
  it.each([
    ['the browser has no IndexedDB', undefined],
    ['IndexedDB refuses to open', refusing],
  ])('restores the saved world when %s', async (_, indexedDB) => {
    const { env, storage } = browser(indexedDB);
    await (await opened(env)).save(WORLD);

    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
    expect(await (await opened(env)).load()).toEqual(WORLD);
  });

  it('has nothing to restore before the first save', async () => {
    const { env } = browser(undefined);
    expect(await (await opened(env)).load()).toBeUndefined();
  });

  it('forgets the world on start over', async () => {
    const { env, storage } = browser(undefined);
    const store = await opened(env);
    await store.save(WORLD);
    await store.clear();

    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('keeps nothing when the browser blocks storage too', async () => {
    const env: StorageEnv = {
      indexedDB: undefined,
      localStorage: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    };
    expect(await openWorldStore(env, registry)).toBeNull();
  });

  it('refuses to restore an unreadable save', async () => {
    const { env, storage } = browser(undefined);
    storage.setItem(STORAGE_KEY, '{"schemaVersion":1}');

    await expect((await opened(env)).load()).rejects.toThrow();
  });
});
