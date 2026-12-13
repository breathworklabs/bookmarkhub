import { useEffect, useState } from 'react'
import { Box, Button, Heading, Text, VStack, Spinner } from '@chakra-ui/react'
import { requestImport } from '@/lib/extensionImport'
import { downloadFile } from '@/lib/exportFormats'
import type { Bookmark } from '@/types/bookmark'

export default function ExtensionImport() {
  const [status, setStatus] = useState(
    'Connecting to the BookmarkHub extension…'
  )
  const [backup, setBackup] = useState<Bookmark[] | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const stop = requestImport(
      setStatus,
      (message, rows) => {
        setStatus(message)
        setBackup(rows)
      },
      (summary) => {
        sessionStorage.setItem('bookmarkhub-imported', 'yes')
        setSaved(true)
        setStatus(summary)
        timer = setTimeout(() => location.replace('/'), 2200)
      }
    )
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])
  return (
    <Box
      minH="100vh"
      display="grid"
      placeItems="center"
      bg="var(--color-bg-primary)"
    >
      <VStack maxW="32rem" gap={5} p={8} textAlign="center" aria-live="polite">
        {!backup && !saved && <Spinner size="lg" />}
        <Heading>
          {backup
            ? 'Import needs attention'
            : saved
              ? 'Bookmarks saved'
              : 'Importing from X'}
        </Heading>
        <Text>{status}</Text>
        {backup && (
          <Button onClick={() => location.reload()}>Retry import</Button>
        )}
        {!!backup?.length && (
          <Button
            onClick={() =>
              downloadFile(
                JSON.stringify({ bookmarks: backup, version: '2.0.0' }),
                'pending-bookmarks.json',
                'application/json'
              )
            }
          >
            Download received bookmarks ({backup.length})
          </Button>
        )}
        {(backup || saved) && (
          <Button variant="outline" onClick={() => location.replace('/')}>
            Open library
          </Button>
        )}
      </VStack>
    </Box>
  )
}
