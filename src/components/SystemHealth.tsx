import { useEffect, useState } from 'react'
import { Box, Button, Flex, Text } from '@chakra-ui/react'
import { inspectHealth } from '@/lib/health'
import { localStorageService } from '@/lib/localStorage'
import { downloadFile } from '@/lib/exportFormats'
import { readCopy } from '@/lib/libraryDatabase'

type Health = Awaited<ReturnType<typeof inspectHealth>>
const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB'
export default function SystemHealth() {
  const [info, setInfo] = useState<Health>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function run(action?: () => Promise<string>) {
    setBusy(true)
    setMessage('')
    try {
      if (action) setMessage(await action())
      setInfo(await inspectHealth())
    } catch {
      setMessage(
        'Could not complete this operation. Check storage space and try again.'
      )
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void run()
  }, [])
  return (
    <Box
      p={4}
      bg="var(--color-bg-secondary)"
      borderRadius="12px"
      textAlign="left"
      w="full"
      data-testid="system-health"
    >
      <Text fontWeight="bold" mb={2}>
        System Health
      </Text>
      <Text fontSize="sm" role="status">
        {busy ? 'Checking local data…' : message}
      </Text>
      {info && (
        <>
          <Text fontSize="sm">
            {info.storage} ·{' '}
            {info.bookmarks === null
              ? 'Library unavailable'
              : info.bookmarks.toLocaleString() + ' bookmarks'}{' '}
            · App {info.app}
          </Text>
          <Text fontSize="sm">
            Chrome extension · {info.extension.version}
            {info.extension.pending !== undefined
              ? ' · ' + info.extension.pending + ' pending'
              : ''}
          </Text>
          {info.usage !== undefined && !!info.quota && (
            <>
              <Text fontSize="sm">
                Estimated site storage · {mb(info.usage)} of {mb(info.quota)}
              </Text>
              <progress
                aria-label="Storage used"
                max={info.quota}
                value={info.usage}
                style={{ width: '100%', accentColor: 'var(--color-blue)' }}
              />
              {info.usage / info.quota >= 0.8 && (
                <Text role="alert">
                  Storage is running low. Export a backup before importing more
                  bookmarks.
                </Text>
              )}
            </>
          )}
          <Flex gap={2} wrap="wrap" my={3}>
            <Button size="sm" disabled={busy} onClick={() => void run()}>
              Run diagnostics
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                downloadFile(
                  JSON.stringify(info, null, 2),
                  'bookmarkhub-diagnostics.json',
                  'application/json'
                )
              }
            >
              Download report
            </Button>
          </Flex>
          <Text fontSize="sm">
            The report excludes bookmark titles, links and tags.
          </Text>
          {info.history.length > 0 && (
            <details>
              <summary>Recent imports from X</summary>
              {info.history.map((h) => (
                <Text key={h.at} fontSize="sm">
                  {new Date(h.at).toLocaleString()} · {h.status} · {h.count}{' '}
                  received
                </Text>
              ))}
            </details>
          )}
          <Text fontWeight="semibold" mt={4}>
            Local backups
          </Text>
          <Text fontSize="sm" mb={2}>
            Up to three copies in this browser, including an automatic copy when
            you open your library each day. Clearing site data removes these
            copies. Download one to keep it elsewhere.
          </Text>
          {info.copies === null ? (
            <Text role="alert">Backup storage unavailable</Text>
          ) : (
            <>
              <Button
                size="sm"
                disabled={busy || !info.bookmarks}
                onClick={() =>
                  void run(async () =>
                    (await localStorageService.backup())
                      ? 'Backup saved.'
                      : 'No bookmarks to save.'
                  )
                }
              >
                Create backup
              </Button>
              {info.copies.map((time) => (
                <Flex key={time} gap={2} align="center" wrap="wrap" mt={2}>
                  <Text fontSize="sm" flex="1">
                    {new Date(time).toLocaleString()}
                  </Text>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        downloadFile(
                          JSON.stringify(await readCopy(time)),
                          'bookmarkhub-' + time + '.json',
                          'application/json'
                        )
                        return 'Backup download started.'
                      })
                    }
                  >
                    Download
                  </Button>
                  <Button
                    size="xs"
                    disabled={busy}
                    onClick={() => {
                      if (
                        !confirm(
                          'Replace the current library with the backup from ' +
                            new Date(time).toLocaleString() +
                            '? Download a copy of any newer data first.'
                        )
                      )
                        return
                      void run(async () => {
                        await localStorageService.restoreCopy(time)
                        location.replace('/')
                        return 'Restored.'
                      })
                    }}
                  >
                    Restore
                  </Button>
                </Flex>
              ))}
            </>
          )}
        </>
      )}
    </Box>
  )
}
