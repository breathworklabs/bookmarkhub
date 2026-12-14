// Run after npm run build. Test Express itself, including the HTML before React starts.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { app } from '../server.js'

const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const origin = 'https://bookmarkhub.app'
const paths = [
  '/',
  '/help',
  '/privacy',
  '/cookies',
  '/terms',
  '/changelog',
  '/upcoming-features',
]
let browser
try {
  const fetchPath = (path) => fetch(base + path, { redirect: 'manual' })
  const xml = await (await fetchPath('/sitemap.xml')).text()
  assert.deepEqual(
    [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]).sort(),
    paths.map((p) => origin + p).sort()
  )
  for (const path of ['/*', '/missing-page', '/assets/missing.js', '/app']) {
    assert.equal((await fetchPath(path)).status, 404, path)
  }
  for (const path of [
    '/settings',
    '/shared',
    '/trash',
    '/s/example',
    '/?import=twitter',
  ]) {
    const response = await fetchPath(path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('x-robots-tag'), 'noindex')
    assert.doesNotMatch(await response.text(), /rel="canonical"|<h1/)
  }
  const redirect = await fetchPath('/welcome?from=test')
  assert.equal(redirect.status, 301)
  assert.equal(redirect.headers.get('location'), '/?from=test')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  for (const javaScriptEnabled of [false, true]) {
    const page = await browser.newPage({ javaScriptEnabled })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort()
    )
    const titles = new Set(),
      descriptions = new Set()
    for (const path of paths) {
      const response = await page.goto(base + path)
      assert.equal(response.status(), 200, path)
      if (javaScriptEnabled) await page.waitForLoadState('networkidle')
      assert.equal(page.url(), base + path)
      assert.equal(await page.locator('h1').count(), 1, path)
      assert.equal(
        await page.locator('link[rel="canonical"]').getAttribute('href'),
        origin + path
      )
      assert.equal(
        await page.locator('meta[property="og:url"]').getAttribute('content'),
        origin + path
      )
      assert.equal(
        JSON.parse(await page.locator('#page-schema').textContent()).url,
        origin + path
      )
      titles.add(await page.title())
      descriptions.add(
        await page.locator('meta[name="description"]').getAttribute('content')
      )
      if (path === '/')
        for (const dest of paths.slice(1))
          assert.ok(await page.locator(`a[href="${dest}"]`).count(), dest)
    }
    assert.equal(titles.size, paths.length)
    assert.equal(descriptions.size, paths.length)
    if (javaScriptEnabled) {
      await page.goto(base + '/')
      await page.locator('a[href="/help"]').click()
      await page
        .locator('link[rel="canonical"][href="https://bookmarkhub.app/help"]')
        .waitFor({ state: 'attached' })
      await page.goBack()
      await page.getByText('Get Started', { exact: true }).first().click()
      await page.getByTestId('onboarding-screen').waitFor()
      await page.getByText('Try Demo', { exact: true }).click()
      await page.getByTestId('x-bookmark-manager').waitFor()
      await page.reload()
      await page.getByTestId('x-bookmark-manager').waitFor()
      await page.goto(base + '/?import=twitter')
      await page.getByText('Importing from X', { exact: true }).waitFor()
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log('SEO passed, JavaScript enabled:', javaScriptEnabled)
  }
} finally {
  await browser?.close()
  server.close()
}
