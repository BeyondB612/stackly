import { PostgresStorageAdapter } from './postgres-adapter';
import { SqliteStorageAdapter } from './sqlite-adapter';
import type { StorageAdapter } from './types';

declare global {
  var __stacklyStoragePromise: Promise<StorageAdapter> | undefined;
}

async function createStorage(): Promise<StorageAdapter> {
  const provider = (process.env.STORAGE_PROVIDER ?? 'sqlite').trim().toLowerCase();

  let adapter: StorageAdapter;
  if (provider === 'postgres' || provider === 'postgresql') {
    const url = process.env.DATABASE_URL?.trim();
    if (!url) {
      throw new Error('DATABASE_URL must be set when STORAGE_PROVIDER=postgres');
    }
    adapter = new PostgresStorageAdapter(url);
  } else {
    const sqlitePath = process.env.SQLITE_PATH?.trim() || './data/stackly.db';
    adapter = new SqliteStorageAdapter(sqlitePath);
  }

  await adapter.init();
  return adapter;
}

export function getStorage(): Promise<StorageAdapter> {
  if (!globalThis.__stacklyStoragePromise) {
    globalThis.__stacklyStoragePromise = createStorage();
  }
  return globalThis.__stacklyStoragePromise;
}

/** Used in tests to inject or reset the singleton storage adapter. */
export async function resetStorageForTests(customAdapter?: StorageAdapter): Promise<void> {
  if (globalThis.__stacklyStoragePromise) {
    try {
      const existing = await globalThis.__stacklyStoragePromise;
      await existing.close();
    } catch {
      // ignore close errors in teardown
    }
    globalThis.__stacklyStoragePromise = undefined;
  }
  if (customAdapter) {
    await customAdapter.init();
    globalThis.__stacklyStoragePromise = Promise.resolve(customAdapter);
  }
}
