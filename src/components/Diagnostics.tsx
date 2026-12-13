import { useEffect, useState } from 'react'
import { Box, Button, Text } from '@chakra-ui/react'
import { useLocation } from 'react-router-dom'
import {
  available,
  choice,
  choose,
  receiveImportFailure,
  reportFailure,
} from '@/lib/diagnostics'

export default function Diagnostics({
  settings = false,
}: { settings?: boolean } = {}) {
  const { pathname, search } = useLocation()
  const [state, setState] = useState(choice)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!available) return
    const sync = () => setState(choice())
    const error = () => void reportFailure('uncaught_error')
    const rejection = () => void reportFailure('unhandled_rejection')
    window.addEventListener('storage', sync)
    window.addEventListener('diagnostics-change', sync)
    if (!settings) window.addEventListener('error', error)
    if (!settings) window.addEventListener('unhandledrejection', rejection)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('diagnostics-change', sync)
      window.removeEventListener('error', error)
      window.removeEventListener('unhandledrejection', rejection)
    }
  }, [settings])
  useEffect(() => {
    if (!available || settings || state !== 'on') return
    window.addEventListener('message', receiveImportFailure)
    window.postMessage(
      { source: 'x-bookmark-manager-app', type: 'X_REGISTER_DIAGNOSTICS' },
      location.origin
    )
    return () => window.removeEventListener('message', receiveImportFailure)
  }, [settings, state])
  if (
    !available ||
    (!settings && (state !== null || pathname !== '/' || search))
  )
    return null
  function save(enabled: boolean) {
    setFailed(!choose(enabled))
    window.dispatchEvent(new Event('diagnostics-change'))
  }
  return (
    <Box
      as="section"
      aria-label="Optional diagnostics"
      position={settings ? 'static' : 'fixed'}
      bottom="16px"
      right="16px"
      maxWidth={settings ? '100%' : 'min(390px, 90vw)'}
      p="4"
      bg="var(--color-bg-primary)"
      border="1px solid var(--color-border)"
      borderRadius="12px"
      zIndex="1200"
    >
      <Text fontWeight="bold">
        Optional diagnostics · {state === 'on' ? 'On' : 'Off'}
      </Text>
      <Text fontSize="sm" mb="3">
        Share app and extension error codes and the app version with Sentry
        (USA). Sentry receives your IP address and browser headers. No bookmarks
        or session recordings. Change this in Settings.{' '}
        <a href="/privacy">Privacy policy</a>
      </Text>
      {failed && (
        <Text role="alert">
          Could not save your choice. Diagnostics are off in this tab.
        </Text>
      )}
      {state !== 'on' && (
        <Button size="sm" onClick={() => save(true)}>
          Allow diagnostics
        </Button>
      )}
      {state !== 'off' && (
        <Button size="sm" ml="2" onClick={() => save(false)}>
          {state === 'on' ? 'Disable diagnostics' : 'No thanks'}
        </Button>
      )}
    </Box>
  )
}
