import { reportFailure } from './diagnostics'
import { localStorageService } from './localStorage'
import { isLibrary, listCopies } from './libraryDatabase'
import { APP_VERSION } from '@/constants/app'

const historyKey = 'bookmarkhub-import-history'
type ImportEvent = { at: number; status: 'saved' | 'failed'; count: number }
export function recordImport(status: ImportEvent['status'], count: number) {
  if (status === 'failed') void reportFailure('extension_import_failed')
  try {
    const recent = JSON.parse(
      localStorage.getItem(historyKey) ?? '[]'
    ) as ImportEvent[]
    localStorage.setItem(
      historyKey,
      JSON.stringify([{ status, count, at: Date.now() }, ...recent.slice(0, 9)])
    )
  } catch {
    /* Optional history must never interrupt an import. */
  }
}

function extensionInfo() {
  return new Promise<{ version: string; pending?: number }>((resolve) => {
    const finish = (version: string, pending?: number) => {
      window.removeEventListener('message', onReply)
      clearTimeout(timer)
      resolve({ version, pending })
    }
    const onReply = (event: MessageEvent) => {
      if (
        event.source !== window ||
        event.origin !== location.origin ||
        event.data?.source !== 'x-bookmark-manager-extension' ||
        event.data.type !== 'X_EXTENSION_READY'
      )
        return
      const reported = event.data.version
      finish(
        typeof reported === 'string' && /^\d+(?:\.\d+){1,3}$/.test(reported)
          ? reported
          : event.data.protocol === 2
            ? 'Connected (protocol 2)'
            : 'Legacy version',
        Number.isSafeInteger(event.data.pending)
          ? event.data.pending
          : undefined
      )
    }
    const timer = setTimeout(() => finish('No response'), 1500)
    window.addEventListener('message', onReply)
    window.postMessage(
      { type: 'X_CHECK_EXTENSION', source: 'x-bookmark-manager-app' },
      location.origin
    )
  })
}

export async function inspectHealth() {
  const [extension, copies, estimate, rows] = await Promise.all([
    extensionInfo(),
    listCopies().catch(() => null),
    navigator.storage?.estimate?.().catch(() => undefined),
    localStorageService.getBookmarks().catch(() => null),
  ])
  let storage = 'Unavailable'
  let history: ImportEvent[] = []
  try {
    const data = JSON.parse(
      localStorage.getItem('x-bookmark-manager-data') ?? '{}'
    )
    storage = isLibrary(data.snapshot)
      ? 'IndexedDB'
      : data.snapshot
        ? 'Legacy snapshot'
        : 'Local storage'
    const recent = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    if (Array.isArray(recent))
      history = recent
        .filter(
          (r) =>
            r &&
            Number.isSafeInteger(r.at) &&
            Number.isSafeInteger(r.count) &&
            ['saved', 'failed'].includes(r.status)
        )
        .slice(0, 10)
        .map(({ at, status, count }) => ({ at, status, count }))
  } catch {
    /* Recovery remains available even for malformed storage. */
  }
  return {
    app: APP_VERSION,
    storage,
    bookmarks: rows?.length ?? null,
    copies,
    extension,
    usage: estimate?.usage,
    quota: estimate?.quota,
    history,
  }
}
