import { bookmarkSchema } from './dataValidation'
import { localStorageService } from './localStorage'
import type { Bookmark } from '@/types/bookmark'
import { useSettingsStore } from '@/store/settingsStore'

type Options = {
  importDuplicates: 'skip' | 'replace' | 'keep-both'
  defaultTags: string[]
}

export function mergeExtensionRows(
  current: Bookmark[],
  incoming: Bookmark[],
  options: Options
) {
  const rows = [...current]
  const urls = new Map<string, number>()
  const sources = new Map<string, number>()
  const index = (row: Bookmark, i: number) => {
    urls.set(row.url, i)
    if (row.source_id) sources.set(row.source_platform + ':' + row.source_id, i)
  }
  rows.forEach(index)
  let next = rows.reduce((max, row) => Math.max(max, Math.ceil(row.id)), 0)
  let added = 0,
    replaced = 0,
    skipped = 0
  for (const row of incoming) {
    const i =
      urls.get(row.url) ??
      sources.get(row.source_platform + ':' + row.source_id)
    if (i !== undefined && options.importDuplicates === 'skip') {
      skipped++
      continue
    }
    const tags = [...new Set([...row.tags, ...options.defaultTags])]
    if (i !== undefined && options.importDuplicates === 'replace') {
      const old = rows[i]
      urls.delete(old.url)
      if (old.source_id)
        sources.delete(old.source_platform + ':' + old.source_id)
      rows[i] = {
        ...old,
        ...row,
        id: old.id,
        collections: old.collections,
        primaryCollection: old.primaryCollection,
        tags: [...new Set([...old.tags, ...tags])],
        is_starred: old.is_starred,
        is_read: old.is_read,
        is_archived: old.is_archived,
        is_deleted: old.is_deleted,
        is_shared: old.is_shared,
      }
      index(rows[i], i)
      replaced++
    } else {
      const item = {
        ...row,
        id: ++next,
        tags,
        collections: ['uncategorized'],
        primaryCollection: 'uncategorized',
      }
      index(item, rows.length)
      rows.push(item)
      added++
    }
  }
  return { rows, added, replaced, skipped }
}

export async function commitExtensionRows(id: string, incoming: Bookmark[]) {
  return navigator.locks.request('bookmarkhub-import', async () => {
    const key = 'x-bookmark-manager-data'
    const current = await localStorageService.getBookmarks()
    const data = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (data.lastExtensionBatch === id)
      return 'Already saved. Opening your library.'
    const options = useSettingsStore.getState()
    const existing = options.isDemoMode
      ? current.filter((row) => row.user_id !== 'demo-user')
      : current
    const { rows, added, replaced, skipped } = mergeExtensionRows(
      existing,
      incoming,
      options.extension
    )
    await localStorageService.saveExtensionBatch(id, rows)
    const verified = await localStorageService.getBookmarks()
    if (
      verified.length !== rows.length ||
      JSON.parse(localStorage.getItem(key) ?? '{}').lastExtensionBatch !== id
    )
      throw new Error('Could not verify the saved library.')
    if (options.isDemoMode) options.setDemoMode(false)
    const target = options.extension.defaultCollection
    if (target && added) {
      const key = 'bookmarkhub_views'
      try {
        const views = JSON.parse(localStorage.getItem(key) ?? '[]')
        const view = views.find((v: { id: string }) => v.id === target)
        if (!view || view.mode !== 'manual')
          throw new Error('Missing manual view')
        view.bookmarkIds = [
          ...new Set([
            ...view.bookmarkIds,
            ...rows.slice(-added).map((row) => String(row.id)),
          ]),
        ]
        view.updatedAt = new Date().toISOString()
        localStorage.setItem(key, JSON.stringify(views))
      } catch {
        return added + ' added. Could not assign the default view.'
      }
    }
    return (
      added +
      ' added · ' +
      replaced +
      ' updated · ' +
      skipped +
      ' duplicates skipped'
    )
  })
}

// A dedicated channel prevents unrelated window messages from being treated as import pages.
export function requestImport(
  progress: (text: string) => void,
  failed: (reason: string, rows: Bookmark[]) => void,
  done: (summary: string) => void
) {
  const { port1, port2 } = new MessageChannel()
  const rows: Bookmark[] = []
  let stopped = false
  let summary = ''
  let committing = false
  const close = () => {
    stopped = true
    clearTimeout(timer)
    port1.close()
  }
  const timeout = () => {
    close()
    if (summary) done(summary)
    else
      failed(
        'No response. Check the extension and retry, or open your library to check earlier imports.',
        rows
      )
  }
  let timer = setTimeout(timeout, 15000)
  port1.onmessage = async ({ data }) => {
    if (stopped) return
    clearTimeout(timer)
    try {
      if (summary) {
        close()
        done(
          data.type === 'retained'
            ? summary + ' · Staged copy retained'
            : summary
        )
        return
      }
      if (committing) return
      if (data.type === 'page') {
        for (const row of data.rows) {
          if (row.thumbnail_url === null) delete row.thumbnail_url
          const result = bookmarkSchema.safeParse(row)
          if (!result.success)
            throw new Error(
              'Invalid bookmark ' +
                (rows.length + 1) +
                ' (' +
                result.error.issues[0].path.join('.') +
                ').'
            )
          rows.push(row)
        }
        progress('Received ' + rows.length + ' bookmarks…')
        timer = setTimeout(timeout, 15000)
        return
      }
      if (data.type === 'empty')
        throw new Error(
          'No pending import. Check your library or start an import on X.'
        )
      if (
        data.type !== 'complete' ||
        !data.id ||
        !rows.length ||
        rows.length !== data.count
      )
        throw new Error(data.message || 'Incomplete transfer. Please retry.')
      committing = true
      progress('Saving ' + rows.length + ' bookmarks…')
      summary = await commitExtensionRows(data.id, rows)
      if (data.unavailable)
        summary += ' · ' + data.unavailable + ' unavailable on X'
      if (stopped) return
      port1.postMessage({ ack: data.id })
      timer = setTimeout(timeout, 2500)
    } catch (error) {
      close()
      failed(
        error instanceof Error
          ? error.message
          : 'Import failed. Check available space.',
        rows
      )
    }
  }
  window.postMessage(
    { type: 'X_REQUEST_SYNC', source: 'x-bookmark-manager-app' },
    location.origin,
    [port2]
  )
  return close
}
