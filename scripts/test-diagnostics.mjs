// Build with VITE_DIAGNOSTICS_ENABLED=true
import { preview } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4189 } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  page.setDefaultTimeout(8000)
  const events = []
  const base = server.resolvedUrls.local[0]
  await page.route('**/*', async (route) => {
    const req = route.request()
    if (req.url() === base + 'api/diagnostics') {
      events.push(req)
      return route.fulfill({ status: 204 })
    }
    if (req.url().startsWith(base)) return route.continue()
    if (new URL(req.url()).hostname.endsWith('.sentry.io')) {
      events.push(req)
      return route.fulfill({ body: '{}', contentType: 'application/json' })
    }
    return route.abort()
  })
  const fail = async () => {
    await page.evaluate(() =>
      window.dispatchEvent(
        new ErrorEvent('error', {
          message: 'SECRET',
          error: new Error('SECRET'),
        })
      )
    )
    await page.waitForTimeout(400)
  }
  await page.goto(base + 'settings?private=SECRET')
  const panel = page.getByRole('region', { name: 'Optional diagnostics' })
  await panel.waitFor()
  await fail()
  assert.equal(events.length, 0)
  await panel.getByText('Allow diagnostics').click()
  await fail()
  assert.equal(events.length, 1)
  assert.equal(events[0].headers().referer, undefined)
  assert.ok(!events[0].postData().includes('SECRET'))
  const data = JSON.parse(events[0].postData())
  assert.deepEqual(data, { code: 'uncaught_error' })
  console.log(Object.keys(data))
  await panel.getByText('Disable diagnostics').click()
  await page.reload()
  await panel.getByText('Allow diagnostics').waitFor()
  await fail()
  assert.equal(events.length, 1)
  console.log('PASS')
} finally {
  await browser.close()
  server.httpServer.close()
}
