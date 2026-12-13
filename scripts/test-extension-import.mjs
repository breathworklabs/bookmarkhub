// Run after vite build. All HTTP requests are intercepted, including X and the app.
import { createServer } from 'node:https'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
const extension = resolve(
  process.env.EXTENSION_PATH || '../bookmarkhub-chrome-extension/direct-import'
)
const site = resolve(process.env.SITE_PATH || 'dist')
// Chrome may begin a service-worker-created tab before Playwright can route it.
const dir = mkdtempSync(join(tmpdir(), 'bookmarkhub-test-'))
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'key',
    '-out',
    'cert',
    '-subj',
    '/CN=bookmarkhub.app',
    '-days',
    '1',
  ],
  { cwd: dir, stdio: 'ignore' }
)
const server = createServer(
  {
    key: readFileSync(join(dir, 'key')),
    cert: readFileSync(join(dir, 'cert')),
  },
  (req, response) => {
    const { pathname } = new URL(req.url, 'https://bookmarkhub.app')
    if (pathname.startsWith('/assets/')) {
      const file = decodeURIComponent(pathname.split('/').pop())
      if (file.includes('/') || file.includes('..')) return response.end()
      response.writeHead(200, {
        'Content-Type': file.endsWith('.js')
          ? 'text/javascript'
          : file.endsWith('.css')
            ? 'text/css'
            : 'image/png',
      })
      response.end(readFileSync(join(site, 'assets', file)))
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.end(readFileSync(join(site, 'index.html')))
  }
)
rmSync(dir, { recursive: true })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
server.unref()
const browser = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROMIUM_PATH,
  channel: 'chromium',
  headless: true,
  args: [
    '--no-proxy-server',
    '--ignore-certificate-errors',
    '--host-resolver-rules=MAP bookmarkhub.app 127.0.0.1:' +
      server.address().port +
      ', MAP * ~NOTFOUND',
    '--disable-extensions-except=' + extension,
    '--load-extension=' + extension,
  ],
})
try {
  browser.setDefaultTimeout(12000)
  const count = Number(process.env.ROWS || 2)
  let failOnce = true
  let transient = !!process.env.RETRY_503
  const diagnostic = process.env.CHECK_DIAGNOSTICS
  const reports = []
  let status = 0
  await browser.route('**/*', async (route) => {
    const { hostname, pathname, searchParams } = new URL(route.request().url())
    if (
      diagnostic &&
      hostname === 'bookmarkhub.app' &&
      pathname === '/api/diagnostics'
    ) {
      const raw = route.request().postData()
      assert.ok(!raw.includes('SECRET'))
      reports.push(JSON.parse(raw).code)
      return route.fulfill({ json: {} })
    }
    if (hostname === 'bookmarkhub.app') {
      const file =
        pathname.startsWith('/assets/') || pathname === '/manifest.json'
          ? decodeURIComponent(pathname.slice(1))
          : 'index.html'
      return route.fulfill({ path: join(site, file) })
    }
    if (hostname !== 'x.com') return route.abort()
    if (pathname === '/i/bookmarks')
      return route.fulfill({
        contentType: 'text/html',
        body: '<body>X fixture</body>',
      })
    if (!pathname.endsWith('/Bookmarks')) return route.abort()
    if (status) return route.fulfill({ status, body: 'SECRET' })
    const start = Number(JSON.parse(searchParams.get('variables')).cursor || 0)
    if (transient) {
      transient = false
      return route.fulfill({ status: 503, body: 'temporary failure' })
    }
    if (start && failOnce) {
      failOnce = false
      return route.fulfill({ json: { errors: [{ message: 'test' }] } })
    }
    const entries = []
    for (let i = start; i < Math.min(count, start + 100); i++) {
      const result = {
        rest_id: String(i + 100),
        legacy: {
          created_at: new Date().toISOString(),
          full_text: 'Sample post ' + i + ' ' + 'a'.repeat(400),
        },
        core: {
          user_results: {
            result: { core: { screen_name: 'test', name: 'Test' } },
          },
        },
      }
      entries.push({
        entryId: 'tweet-' + i,
        content: { itemContent: { tweet_results: { result } } },
      })
    }
    if (start + 100 < count)
      entries.push({
        entryId: 'cursor-bottom',
        content: { value: String(start + 100) },
      })
    return route.fulfill({
      json: {
        data: {
          bookmark_timeline_v2: {
            timeline: {
              instructions: [{ type: 'TimelineAddEntries', entries }],
            },
          },
        },
      },
    })
  })
  browser.on('page', (p) => p.on('pageerror', (e) => console.error(e.message)))
  if (diagnostic) {
    const settings = await browser.newPage()
    await settings.goto('https://bookmarkhub.app/settings')
    const allow = settings.getByText('Allow diagnostics', { exact: true })
    await allow.waitFor()
    async function simulate(http) {
      status = http
      const x = await browser.newPage()
      await x.goto('https://x.com/i/bookmarks')
      await x.locator('#bookmarkx-fetch-btn').click()
      await x.getByText('Try again').waitFor()
      await x.close()
      status = 0
    }
    await simulate(429)
    await allow.click()
    await settings.waitForTimeout(350)
    for (const http of [401, 429, 200]) await simulate(http)
    await settings.waitForTimeout(500)
    assert.deepEqual(reports, [
      'X_AUTH_FAILED',
      'X_RATE_LIMIT',
      'X_API_CHANGED',
    ])
    await settings.getByText('Disable diagnostics').click()
    await simulate(500)
    assert.equal(reports.length, 3)
    await allow.click()
    await settings.close()
  }
  if (process.env.FAIL_WRITE)
    await browser.addInitScript(() => {
      if (
        location.hostname !== 'bookmarkhub.app' ||
        sessionStorage.didFail ||
        JSON.parse(localStorage.getItem('x-bookmark-manager-data') || '{}')
          .lastExtensionBatch
      )
        return
      sessionStorage.didFail = 'true'
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (
          key === 'x-bookmark-manager-data' &&
          JSON.parse(value).lastExtensionBatch
        )
          throw new DOMException('No space', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    })
  const page = await browser.newPage()
  await page.goto('https://x.com/i/bookmarks')
  const opened = browser.waitForEvent('page', { timeout: 60000 })
  await page.locator('#bookmarkx-fetch-btn').click()
  if (count > 100) {
    await page.getByText('Try again').click()
    await page.getByText(/Resume previous import/).click()
  }
  const app = await opened
  await app.waitForLoadState('domcontentloaded')
  if (process.env.FAIL_WRITE) {
    await app.getByText('Import needs attention').waitFor()
    assert.equal(
      await browser
        .serviceWorkers()[0]
        .evaluate(
          async () => (await chrome.storage.local.get('pending')).pending.count
        ),
      count
    )
    if (diagnostic) {
      await app.waitForTimeout(500)
      assert.equal(reports.at(-1), 'STORAGE_QUOTA_EXCEEDED')
      console.log('Verified', reports)
    }
    await app.getByText('Retry import').click()
  }
  await app
    .waitForURL('https://bookmarkhub.app/', { timeout: 20000 })
    .catch(async (err) => {
      console.log((await app.locator('body').innerText()).slice(0, 300))
      throw err
    })
  await app.getByText('All Bookmarks', { exact: true }).first().waitFor()
  const state = () =>
    app.evaluate(() =>
      JSON.parse(localStorage.getItem('x-bookmark-manager-data'))
    )
  const data = await state()
  assert.equal(data.metadata.totalBookmarks, count)
  assert.ok(data.lastExtensionBatch)
  assert.match(data.snapshot, /^records:/)
  const sw = browser.serviceWorkers()[0]
  assert.deepEqual(await sw.evaluate(() => chrome.storage.local.get(null)), {})
  await app.reload()
  await app.getByText('All Bookmarks', { exact: true }).first().waitFor()
  if (count < 100) {
    await app.evaluate(() => {
      const key = 'x-bookmark-manager-data'
      const state = JSON.parse(localStorage.getItem(key))
      state.appState.lastImportSource = 'file'
      localStorage.setItem(key, JSON.stringify(state))
    })
    const again = browser.waitForEvent('page')
    await page.reload()
    await page.locator('#bookmarkx-fetch-btn').click()
    const second = await again
    await second.waitForLoadState('domcontentloaded')
    await second.getByText(/duplicates skipped/).waitFor()
    await second.waitForURL('https://bookmarkhub.app/')
    assert.equal((await state()).metadata.totalBookmarks, count)
    assert.notEqual((await state()).lastExtensionBatch, data.lastExtensionBatch)
    assert.deepEqual(
      await sw.evaluate(() => chrome.storage.local.get(null)),
      {}
    )
  }
  await app.goto('https://bookmarkhub.app/settings')
  const health = app.getByTestId('system-health')
  await health.getByText(/IndexedDB/).waitFor()
  if (process.env.RETRY_503)
    await health
      .getByText(
        'Chrome extension · ' +
          JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'))
            .version
      )
      .waitFor()
  await health.getByText('Create backup').click()
  await health.getByText('Backup saved.').waitFor()
  await health.getByText('Restore', { exact: true }).first().waitFor()
  console.log('OK', count, data.snapshot ? 'IndexedDB' : 'inline')
} finally {
  await browser.close()
  server.close()
}
