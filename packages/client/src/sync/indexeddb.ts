// The browser's IndexedDB as the storage of the replicas, kept apart from the rest of the client,
// which also runs where there is no DOM, such as the command line.

import type { KeyValueStorage } from './stores.ts'

/** The browser's IndexedDB as a key-value storage, in one object store of the database `name`. */
export function indexedDbStorage(name = 'wica', factory: IDBFactory = indexedDB): KeyValueStorage {
  const STORE = 'values'
  let opened: Promise<IDBDatabase> | null = null
  const database = () =>
    (opened ??= new Promise((resolve, reject) => {
      const request = factory.open(name, 1)
      request.addEventListener('upgradeneeded', () => request.result.createObjectStore(STORE))
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(request.error))
    }))
  const run = async <A>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<A>,
  ): Promise<A> => {
    const db = await database()
    return new Promise((resolve, reject) => {
      const request = work(db.transaction(STORE, mode).objectStore(STORE))
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(request.error))
    })
  }
  return {
    getItem: async (key) => {
      const found = await run<unknown>('readonly', (store) => store.get(key))
      return typeof found === 'string' ? found : null
    },
    setItem: async (key, value) => void (await run('readwrite', (store) => store.put(value, key))),
    removeItem: async (key) => void (await run('readwrite', (store) => store.delete(key))),
    keys: async () =>
      (await run('readonly', (store) => store.getAllKeys())).filter(
        (key): key is string => typeof key === 'string',
      ),
  }
}
