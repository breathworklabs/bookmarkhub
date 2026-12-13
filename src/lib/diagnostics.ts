import { APP_VERSION } from '@/constants/app'

const dsn = import.meta.env.VITE_OPT_IN_SENTRY_DSN
export const available =
  import.meta.env.PROD &&
  /^https:\/\/[a-f0-9]+@o\d+\.ingest(?:\.\w+)?\.sentry\.io\/\d+$/.test(
    dsn || ''
  )
export const preference = 'bookmarkhub-diagnostics-v1'
let blocked = false
export function choice() {
  try {
    if (blocked) return 'off'
    return localStorage.getItem(preference)
  } catch {
    return 'off'
  }
}

export function choose(enabled: boolean) {
  blocked = !enabled
  try {
    localStorage.setItem(preference, enabled ? 'on' : 'off')
    return true
  } catch {
    blocked = true
    return false
  }
}

const failures = [
  'extension_import_failed',
  'uncaught_error',
  'unhandled_rejection',
] as const
type Code = (typeof failures)[number]
const last = new Map<Code, number>()
export async function reportFailure(code: Code) {
  if (!available || choice() !== 'on' || !failures.includes(code)) return
  const now = Date.now()
  if (now - (last.get(code) ?? 0) < 60000) return
  last.set(code, now)
  try {
    const sdk = await import('@sentry/react')
    if (choice() !== 'on') return
    const client = new sdk.BrowserClient({
      dsn,
      integrations: [],
      stackParser: sdk.defaultStackParser,
      sendClientReports: false,
      transport: (options) =>
        sdk.makeFetchTransport({
          ...options,
          fetchOptions: { referrerPolicy: 'no-referrer', credentials: 'omit' },
        }),
      beforeSend: (event) =>
        choice() === 'on'
          ? {
              type: undefined,
              event_id: event.event_id,
              timestamp: event.timestamp,
              message: code,
              level: 'error',
              environment: 'production',
              release: 'bookmarkhub@' + APP_VERSION,
            }
          : null,
    })
    client.init()
    client.captureEvent({ message: code })
    await client.close(3000)
  } catch {
    /* Diagnostics must not interfere with normal operation. */
  }
}
