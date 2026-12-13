import assert from 'node:assert/strict'
import express from 'express'
import { once } from 'node:events'
import { diagnostics } from '../diagnostics-server.js'
const app = express()
const captured = []
app.use(
  '/api/diagnostics',
  diagnostics(
    'https://abc123@o123.ingest.us.sentry.io/123',
    async (url, options) => {
      captured.push({ url, options })
      return new Response('{}')
    }
  )
)
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const post = async (body, origin = 'https://bookmarkhub.app') =>
    (
      await fetch(
        'http://127.0.0.1:' + server.address().port + '/api/diagnostics',
        {
          method: 'POST',
          headers: {
            origin,
            'content-type': 'application/json',
            'user-agent': 'SECRET',
            cookie: 'id=SECRET',
            'x-forwarded-for': '192.0.2.111',
            'x-real-ip': '192.0.2.111',
            referer: 'https://example.org/SECRET',
          },
          body: JSON.stringify(body),
        }
      )
    ).status
  const valid = { code: 'X_RATE_LIMIT' }
  assert.equal(await post({ ...valid, ip: '192.0.2.111' }), 400)
  assert.equal(await post({ code: 'SECRET' }), 400)
  assert.equal(await post(valid, 'https://example.org'), 403)
  assert.equal(await post(valid), 204)
  assert.equal(await post(valid), 429)
  assert.equal(captured.length, 1)
  const { headers, body } = captured[0].options
  assert.deepEqual(Object.keys(headers).sort(), [
    'Content-Type',
    'X-Sentry-Auth',
  ])
  assert.doesNotMatch(JSON.stringify(captured), /SECRET|192\.0\.2\.111/)
  const event = JSON.parse(body.split('\n')[2])
  assert.equal(event.message, valid.code)
  assert.equal(event.sdk.settings.infer_ip, 'never')
  console.log('PASS relay')
} finally {
  server.close()
}
