import type { Bookmark } from '@/types/bookmark'

// Always acquire the same origin-wide lock before reading the state to mutate.
// Serialise callers within this tab on browsers without the Web Locks API.
let queue = Promise.resolve()
export function withLibraryLock<T>(run: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks)
    return navigator.locks.request('bookmarkhub-library-write', run)
  const task = queue.then(run)
  queue = task.then(
    () => undefined,
    () => undefined
  )
  return task
}

const records = 'records'
const copies = 'copies'
const generations = 'generations'
const prefix = 'records:'
export const isLibrary = (id?: string) => !!id?.startsWith(prefix)
export const supportsDatabase = () => typeof indexedDB !== 'undefined'

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('bookmarkhub-records', 1)
    req.onupgradeneeded = () => {
      for (const name of [records, copies, generations])
        req.result.createObjectStore(name)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () =>
      reject(new Error('Close older BookmarkHub tabs and retry.'))
    req.onsuccess = () => resolve(req.result)
  })
}

async function transaction<T>(
  names: string[],
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction) => () => T
) {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(names, mode)
      tx.onabort = () =>
        reject(tx.error ?? new Error('Library transaction aborted'))
      try {
        const result = action(tx)
        tx.oncomplete = () => {
          try {
            resolve(result())
          } catch (error) {
            reject(error)
          }
        }
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}

const range = (key: string) => IDBKeyRange.bound([key], [key, []], false, true)

export async function createLibrary(rows: Bookmark[]) {
  const id = prefix + crypto.randomUUID()
  await transaction([records, generations], 'readwrite', (tx) => {
    const store = tx.objectStore(records)
    for (const row of rows) store.add(row, [id, row.id])
    tx.objectStore(generations).add(rows.length, id)
    return () => id
  })
  return id
}

export function readLibrary(id: string): Promise<Bookmark[]> {
  return transaction([records, generations], 'readonly', (tx) => {
    const rows = tx.objectStore(records).getAll(range(id))
    const count = tx.objectStore(generations).get(id)
    return () => {
      if (count.result !== rows.result.length)
        throw new Error(
          'Library incomplete. Restore a local backup from System Health.'
        )
      return rows.result
    }
  })
}

export function discardLibrary(id: string) {
  return transaction([records, generations], 'readwrite', (tx) => {
    tx.objectStore(records).delete(range(id))
    tx.objectStore(generations).delete(id)
    return () => undefined
  })
}

// Single-record edits never rewrite the rest of the collection.
export function editRecord(
  key: string,
  id: number,
  patch: Partial<Bookmark> | 'toggle' | 'delete'
) {
  return transaction([records, generations], 'readwrite', (tx) => {
    const store = tx.objectStore(records)
    const meta = tx.objectStore(generations)
    const count = meta.get(key)
    const read = store.get([key, id])
    let result: Bookmark
    read.onsuccess = () => {
      const old = read.result as Bookmark | undefined
      if (!old || typeof count.result !== 'number') return
      if (patch === 'delete') {
        result = old
        store.delete([key, id])
        meta.put(count.result - 1, key)
      } else {
        result = {
          ...old,
          ...(patch === 'toggle' ? { is_starred: !old.is_starred } : patch),
          id,
          updated_at: new Date().toISOString(),
        }
        store.put(result, [key, id])
      }
    }
    return () => {
      if (!result) throw new Error('Bookmark with id ' + id + ' not found')
      return result
    }
  })
}

export function addRecord(key: string, row: Bookmark) {
  return transaction([records, generations], 'readwrite', (tx) => {
    const store = tx.objectStore(records)
    const meta = tx.objectStore(generations)
    const count = meta.get(key)
    const last = store.openKeyCursor(range(key), 'prev')
    let saved: Bookmark
    last.onsuccess = () => {
      if (typeof count.result !== 'number') return
      const highest =
        (last.result?.key as [string, number] | undefined)?.[1] ?? 0
      const id = row.id || Math.floor(highest) + 1
      saved = { ...row, id }
      store.add(saved, [key, id])
      meta.put(count.result + 1, key)
    }
    return () => {
      if (!saved) throw new Error('Library unavailable')
      return saved
    }
  })
}

export type Backup = { bookmarks: Bookmark[]; [name: string]: unknown }
export function listCopies(): Promise<number[]> {
  return transaction([copies], 'readonly', (tx) => {
    const keys = tx.objectStore(copies).getAllKeys()
    return () => (keys.result as number[]).reverse()
  })
}
export async function keepCopy(data: Backup) {
  const keys = await listCopies()
  const timestamp = Math.max(Date.now(), (keys[0] ?? 0) + 1)
  await transaction([copies], 'readwrite', (tx) => {
    const store = tx.objectStore(copies)
    store.add(data, timestamp)
    for (const key of keys.slice(2)) store.delete(key)
    return () => undefined
  })
  return timestamp
}
export function readCopy(timestamp: number): Promise<Backup> {
  return transaction([copies], 'readonly', (tx) => {
    const req = tx.objectStore(copies).get(timestamp)
    return () => {
      if (!Array.isArray(req.result?.bookmarks))
        throw new Error('Backup unavailable')
      return req.result
    }
  })
}
export function clearDatabase() {
  return transaction([copies, records, generations], 'readwrite', (tx) => {
    for (const name of [copies, records, generations])
      tx.objectStore(name).clear()
    return () => undefined
  })
}
