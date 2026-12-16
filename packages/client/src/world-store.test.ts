import { registry } from '@kith/content';
import { addCoins, type Language, type Mind } from '@kith/engine';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { fixture } from './fixture-worlds.js';
import prototypeSave from '../../content/src/prototype-v22.fixture.json?raw';
import {
  IMPORTED_KEY,
  openWorldStore,
  PROTOTYPE_KEY,
  restoreWorld,
  STORAGE_KEY,
  type StorageEnv,
  type WorldStore,
} from './world-store.js';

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

describe('restoreWorld from the v2.2 prototype', () => {
  const restored = (env: StorageEnv) =>
    opened(env).then((store) => restoreWorld(store, env, registry));

  it.each([
    ['IndexedDB', new IDBFactory()],
    ['localStorage', undefined],
  ])('imports its mind and garden into %s', async (_, indexedDB) => {
    const { env, storage } = browser(indexedDB);
    storage.setItem(PROTOTYPE_KEY, prototypeSave);

    const world = await restored(env);
    const kith = Object.values(world!.entities).filter(
      (e) => e.type === 'kith',
    );
    expect(kith.map((k) => (k.state as { name: string }).name)).toEqual([
      'Pip',
      'Moss',
    ]);
    const pip = kith[0]!.state as Mind & Language;
    expect(Object.keys(pip.lexicon)).toEqual(['bees', 'no']);
    expect(pip.needs).toEqual(JSON.parse(prototypeSave).kith[0].d);
    expect(world!.player.name).toBe('Alex');
    expect(Object.values(world!.entities).map((e) => e.type)).toEqual(
      expect.arrayContaining(['ball', 'shelter', 'beehive', 'river', 'tock']),
    );
    expect(await (await opened(env)).load()).toEqual(world);
    expect(storage.getItem(PROTOTYPE_KEY)).toBe(prototypeSave);
  });

  it('imports once: a second restore keeps the garden as played since', async () => {
    const { env, storage } = browser(new IDBFactory());
    storage.setItem(PROTOTYPE_KEY, prototypeSave);
    const imported = (await restored(env))!;
    const played = addCoins(imported, 7);
    await (await opened(env)).save(played);

    expect(await restored(env)).toEqual(played);
  });

  it('does not bring the prototype garden back after starting over', async () => {
    const { env, storage } = browser(new IDBFactory());
    storage.setItem(PROTOTYPE_KEY, prototypeSave);
    await restored(env);
    await (await opened(env)).clear();

    expect(await restored(env)).toBeUndefined();
  });

  it('keeps a garden already started here over the prototype one', async () => {
    const { env, storage } = browser(new IDBFactory());
    await (await opened(env)).save(WORLD);
    storage.setItem(PROTOTYPE_KEY, prototypeSave);

    expect(await restored(env)).toEqual(WORLD);
    expect(storage.getItem(IMPORTED_KEY)).toBeNull();
  });

  it('has nothing to restore without a prototype save', async () => {
    const { env } = browser(new IDBFactory());
    expect(await restored(env)).toBeUndefined();
  });

  it('refuses an unreadable prototype save, keeping nothing', async () => {
    const { env, storage } = browser(new IDBFactory());
    storage.setItem(PROTOTYPE_KEY, '{"kith":"nope"}');

    await expect(restored(env)).rejects.toThrow();
    expect(await (await opened(env)).load()).toBeUndefined();
  });

  it('does not mark the import done when saving it fails', async () => {
    const { env, storage } = browser(new IDBFactory());
    storage.setItem(PROTOTYPE_KEY, prototypeSave);
    const failing: WorldStore = {
      load: async () => undefined,
      save: () => Promise.reject(new Error('quota')),
      clear: async () => {},
    };

    await expect(restoreWorld(failing, env, registry)).rejects.toThrow();
    expect(storage.getItem(IMPORTED_KEY)).toBeNull();
  });

  it('keeps the imported garden when the import cannot be marked', async () => {
    const { env, storage } = browser(new IDBFactory());
    storage.setItem(PROTOTYPE_KEY, prototypeSave);
    const setItem = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (key === IMPORTED_KEY)
        throw new DOMException('full', 'QuotaExceededError');
      setItem(key, value);
    };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

    const world = await restored(env);
    quiet.mockRestore();
    expect(world).toBeDefined();
    expect(await (await opened(env)).load()).toEqual(world);
  });
});
