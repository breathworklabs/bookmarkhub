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

const xFailures = [
  'X_RATE_LIMIT',
  'X_AUTH_FAILED',
  'X_API_CHANGED',
  'X_SERVER_UNAVAILABLE',
  'X_NETWORK_ERROR',
  'X_RESPONSE_ERROR',
  'X_REPEATED_PAGE',
] as const
export function receiveImportFailure(event: MessageEvent) {
  if (
    event.source !== window ||
    event.origin !== location.origin ||
    event.data?.source !== 'x-bookmark-manager-extension' ||
    event.data?.type !== 'X_IMPORT_FAILURE'
  )
    return
  const code = xFailures.find((value) => value === event.data.code)
  if (code) void reportFailure(code)
}
const failures = [
  ...xFailures,
  'STORAGE_QUOTA_EXCEEDED',
  'IMPORT_SAVE_FAILED',
  'IMPORT_INVALID_RECORD',
  'IMPORT_INTERRUPTED',
  'EXTENSION_CONNECTION_FAILED',
  'EXTENSION_READ_FAILED',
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
