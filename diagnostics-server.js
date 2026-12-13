import express from 'express'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const version = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
).version
const codes = new Set([
  'X_RATE_LIMIT',
  'X_AUTH_FAILED',
  'X_API_CHANGED',
  'X_SERVER_UNAVAILABLE',
  'X_NETWORK_ERROR',
  'X_RESPONSE_ERROR',
  'X_REPEATED_PAGE',
  'STORAGE_QUOTA_EXCEEDED',
  'IMPORT_SAVE_FAILED',
  'IMPORT_INVALID_RECORD',
  'IMPORT_INTERRUPTED',
  'EXTENSION_CONNECTION_FAILED',
  'EXTENSION_READ_FAILED',
  'uncaught_error',
  'unhandled_rejection',
])

// Build a new event from a fixed vocabulary. Never proxy the incoming request.
export function diagnostics(dsn, send = fetch) {
  const router = express.Router()
  const match =
    /^https:\/\/([a-f0-9]+)@(o\d+\.ingest(?:\.\w+)?\.sentry\.io)\/(\d+)$/.exec(
      dsn || ''
    )
  const recent = new Map()
  router.post(
    '/',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store')
      if (!match) return res.sendStatus(503)
      if (
        req.get('origin') !== 'https://bookmarkhub.app' ||
        !req.is('application/json')
      )
        return res.sendStatus(403)
      next()
    },
    express.json({ limit: 128, inflate: false }),
    async (req, res) => {
      const code = req.body?.code
      if (!codes.has(code) || Object.keys(req.body).length !== 1)
        return res.sendStatus(400)
      // Bound outbound volume per code, without tracking individual visitors.
      const now = Date.now()
      if (now - (recent.get(code) || 0) < 30000) return res.sendStatus(429)
      recent.set(code, now)
      const [, key, host, project] = match
      const event_id = randomUUID().replaceAll('-', '')
      const event = {
        event_id,
        timestamp: now / 1000,
        message: code,
        level: 'error',
        environment: 'production',
        release: 'bookmarkhub@' + version,
        sdk: {
          name: 'bookmarkhub.relay',
          version,
          settings: { infer_ip: 'never' },
        },
      }
      try {
        const response = await send(
          'https://' + host + '/api/' + project + '/envelope/',
          {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
            headers: {
              'Content-Type': 'application/x-sentry-envelope',
              'X-Sentry-Auth': 'Sentry sentry_version=7, sentry_key=' + key,
            },
            body:
              [{ event_id }, { type: 'event' }, event]
                .map((item) => JSON.stringify(item))
                .join('\n') + '\n',
          }
        )
        await response.body?.cancel()
        return res.sendStatus(response.ok ? 204 : 502)
      } catch {
        return res.sendStatus(502)
      }
    }
  )
  // Body-parser errors can contain the original request body. Do not log them.
  router.use((_error, _req, res, _next) => res.sendStatus(400))
  return router
}
