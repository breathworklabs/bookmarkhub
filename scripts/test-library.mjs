// Exercise browser storage with isolated profiles and synthetic records. No production data.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({
  server: { host: '127.0.0.1', port: 5187, https: undefined },
})
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
})
try {
  const context = await browser.newContext()
  await context.route('**/storage-test', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>Test</title>' })
  )
  const pages = await Promise.all([context.newPage(), context.newPage()])
  for (const page of pages) {
    await page.goto(base + 'storage-test')
    await page.evaluate(async () => {
      window.db = (await import('/src/lib/localStorage.ts')).localStorageService
      window.copies = (await import('/src/lib/libraryDatabase.ts')).listCopies
      const example = (await import('/src/data/mockBookmarks.ts'))
        .mockBookmarks[0]
      window.fixture = (n) =>
        Array.from({ length: n }, (_, i) => ({
          ...example,
          id: i + 1,
          user_id: 'test',
          title: 'Record ' + i,
          url: 'https://example.org/' + i,
          source_id: String(i),
        }))
      window.key = 'x-bookmark-manager-data'
    })
  }
  const [first, second] = pages
  for (const size of [1000, 10000, 50000]) {
    const stats = await first.evaluate(async (n) => {
      const rows = fixture(n)
      const start = performance.now()
      if (n === 1000)
        localStorage.setItem(
          key,
          JSON.stringify({
            bookmarks: rows,
            metadata: { totalBookmarks: n },
            version: '2.0.0',
          })
        )
      else await db.importData({ bookmarks: rows })
      const read = await db.getBookmarks()
      const loaded = performance.now()
      const pointer = JSON.parse(localStorage.getItem(key)).snapshot
      await db.updateBookmark(1, { title: 'Edited' })
      const edited = performance.now()
      if (pointer !== JSON.parse(localStorage.getItem(key)).snapshot)
        throw Error('Rewrote library for a single edit')
      const snapshot = await db.exportData()
      if (
        snapshot.bookmarks.find((b) => b.id === 1)?.title !== 'Edited' ||
        read.length !== n
      )
        throw Error('Missing data')
      return {
        count: snapshot.bookmarks.length,
        loadMs: Math.round(loaded - start),
        editMs: Math.round(edited - loaded),
        pointer,
      }
    }, size)
    assert.equal(stats.count, size)
    assert.match(stats.pointer, /^records:/)
    console.log(
      size,
      'records, load + migration/import',
      stats.loadMs,
      'ms, single edit',
      stats.editMs,
      'ms'
    )
  }
  await Promise.all(
    pages.map((page, i) =>
      page.evaluate((i) => db.updateBookmark(i + 1, { title: 'Tab ' + i }), i)
    )
  )
  const result = await first.evaluate(async () => {
    const rows = await db.getBookmarks()
    const time = await db.backup()
    const latest = await copies()
    await db.deleteBookmark(1)
    await db.restoreCopy(time)
    return {
      titles: [1, 2].map((id) => rows.find((row) => row.id === id)?.title),
      copies: latest.length,
      restored: (await db.getBookmarks()).length,
    }
  })
  assert.deepEqual(result, {
    titles: ['Tab 0', 'Tab 1'],
    copies: 3,
    restored: 50000,
  })
  await first.evaluate(async () => {
    await db.clearAllData()
    const rows = fixture(2)
    const keyId = await (
      await import('/src/lib/bookmarkSnapshots.ts')
    ).writeSnapshot(rows)
    localStorage.setItem(
      key,
      JSON.stringify({
        snapshot: keyId,
        bookmarks: [],
        metadata: { totalBookmarks: 2 },
      })
    )
    if ((await db.getBookmarks()).length !== 2)
      throw Error('Legacy snapshot lost')
    const [time] = await copies()
    localStorage.setItem(key, 'broken')
    await db.restoreCopy(time)
    if ((await db.getBookmarks()).length !== 2) throw Error('Recovery failed')
    await db.clearAllData()
    if ((await copies()).length) throw Error('Copies still present')
  })
  console.log(
    'OK parallel edits, backup rotation, restore, legacy snapshots, corrupt JSON and clear'
  )
} finally {
  await browser.close()
  await server.close()
}
