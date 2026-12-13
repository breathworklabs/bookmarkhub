import type { Bookmark } from '@/types/bookmark'

// Write an immutable snapshot before switching the small localStorage pointer.
// A failed commit leaves the previous library readable.
async function transact<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('bookmarkhub-library', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => resolve(open.result)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('snapshots', mode)
      tx.onabort = () =>
        reject(tx.error ?? new Error('Library transaction aborted'))
      const request = run(tx.objectStore('snapshots'))
      tx.oncomplete = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}

export async function readSnapshot(key: string): Promise<Bookmark[]> {
  const records = await transact('readonly', (store) => store.get(key))
  if (!Array.isArray(records))
    throw new Error('Saved library unavailable. Restore a backup or retry.')
  return records
}

export async function writeSnapshot(records: Bookmark[]) {
  const key = crypto.randomUUID()
  await transact('readwrite', (store) => store.add(records, key))
  return key
}

export async function removeSnapshot(key?: string) {
  if (key) await transact('readwrite', (store) => store.delete(key))
}
