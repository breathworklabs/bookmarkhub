export const available =
  import.meta.env.PROD && import.meta.env.VITE_DIAGNOSTICS_ENABLED === 'true'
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
    await fetch('/api/diagnostics', {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(7000),
    })
  } catch {
    /* Diagnostics must not interfere with normal operation. */
  }
}
