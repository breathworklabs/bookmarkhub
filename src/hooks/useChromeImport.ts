import { useState, useCallback } from 'react'
import { useBookmarkStore } from '@/store/bookmarkStore'
import {
  importChromeBookmarks,
  validateBookmarkFile,
} from '@/services/chromeBookmarkImport'
import { sanitizeBookmark } from '@/lib/dataValidation'
import { localStorageService } from '@/lib/localStorage'
import type {
  ChromeImportResult,
  ChromeImportProgress,
} from '@/services/chromeBookmarkImport'

interface UseChromeImportState {
  isImporting: boolean
  progress: ChromeImportProgress | null
  result: ChromeImportResult | null
  error: string | null
}

interface UseChromeImportReturn extends UseChromeImportState {
  importBookmarks: (file: File) => Promise<void>
  reset: () => void
}

export function useChromeImport(): UseChromeImportReturn {
  const [state, setState] = useState<UseChromeImportState>({
    isImporting: false,
    progress: null,
    result: null,
    error: null,
  })

  const loadBookmarks = useBookmarkStore((s) => s.loadBookmarks)
  const addActivityLog = useBookmarkStore((s) => s.addActivityLog)

  const importBookmarks = useCallback(
    async (file: File) => {
      setState({
        isImporting: true,
        progress: null,
        result: null,
        error: null,
      })

      try {
        const validation = validateBookmarkFile(file)
        if (!validation.valid) {
          setState((prev) => ({
            ...prev,
            isImporting: false,
            error: validation.error || 'Invalid file',
          }))
          return
        }

        const result = await importChromeBookmarks(
          file,
          'local-user',
          (progress) => {
            setState((prev) => ({ ...prev, progress }))
          }
        )

        if (!result.success) {
          setState((prev) => ({
            ...prev,
            isImporting: false,
            result,
            error: result.errors.join(', '),
          }))
          return
        }

        if (result.bookmarks && result.bookmarks.length > 0) {
          setState((prev) => ({
            ...prev,
            progress: {
              phase: 'saving',
              current: 0,
              total: result.bookmarks!.length,
              message: 'Saving bookmarks...',
            },
          }))

          let savedCount = 0
          const errors: string[] = []

          for (let i = 0; i < result.bookmarks.length; i++) {
            try {
              const sanitized = sanitizeBookmark(result.bookmarks[i])
              if (sanitized) {
                await localStorageService.createBookmark(sanitized)
                savedCount++

                if (i % 10 === 0) {
                  setState((prev) => ({
                    ...prev,
                    progress: {
                      phase: 'saving',
                      current: i,
                      total: result.bookmarks!.length,
                      message: `Saving ${i}/${result.bookmarks!.length} bookmarks...`,
                    },
                  }))
                }
              }
            } catch (error) {
              errors.push(
                `Failed to save bookmark ${i}: ${error instanceof Error ? error.message : 'Unknown error'}`
              )
            }
          }

          await loadBookmarks()
          addActivityLog(
            'Imported Browser Bookmarks',
            `${savedCount} bookmarks`
          )

          setState({
            isImporting: false,
            progress: {
              phase: 'complete',
              current: savedCount,
              total: result.bookmarks.length,
              message: `Import complete: ${savedCount} bookmarks saved`,
            },
            result: {
              success: true,
              imported: savedCount,
              skipped: result.bookmarks.length - savedCount,
              errors,
            },
            error:
              errors.length > 0
                ? `${errors.length} bookmarks failed to save`
                : null,
          })
        } else {
          setState({
            isImporting: false,
            progress: null,
            result,
            error: 'No bookmarks found in file',
          })
        }
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error occurred'

        setState({
          isImporting: false,
          progress: null,
          result: {
            success: false,
            imported: 0,
            skipped: 0,
            errors: [errorMessage],
          },
          error: errorMessage,
        })
      }
    },
    [loadBookmarks, addActivityLog]
  )

  const reset = useCallback(() => {
    setState({
      isImporting: false,
      progress: null,
      result: null,
      error: null,
    })
  }, [])

  return {
    ...state,
    importBookmarks,
    reset,
  }
}
