import { requestImport } from '@/lib/extensionImport'
import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { useBookmarkStore } from '@/store/bookmarkStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useViewStore } from '@/store/viewStore'
import { runMigration, isMigrated } from '@/utils/viewMigration'
import { initAllPerformanceMonitoring } from '@/lib/performance'
import { localStorageService } from '@/lib/localStorage'
import { logger } from '@/lib/logger'

export const useInitializeApp = () => {
  const [hasExistingBookmarks, setHasExistingBookmarks] = useState<
    boolean | null
  >(null)
  const [isInitializing, setIsInitializing] = useState(false)
  const [hasCorruptedStorage, setHasCorruptedStorage] = useState(false)
  const isLoading = useBookmarkStore((state) => state.isLoading)
  const error = useBookmarkStore((state) => state.error)
  const bookmarks = useBookmarkStore((state) => state.bookmarks)

  const hasInitialized = useRef(false)
  const protocol = useRef(1)

  useEffect(() => {
    // Prevent duplicate initialization
    if (hasInitialized.current) {
      return
    }

    hasInitialized.current = true

    // Initialize performance monitoring (privacy-first, local logging only)
    initAllPerformanceMonitoring()

    // First, synchronously check if we have existing bookmarks
    const checkExistingBookmarks = async () => {
      try {
        const recoverableRawStorage = localStorageService.getCorruptedStorage()
        if (recoverableRawStorage !== null) {
          setHasCorruptedStorage(true)
          setHasExistingBookmarks(false)
          return
        }

        // Direct synchronous localStorage check from consolidated storage
        const stored = localStorage.getItem('x-bookmark-manager-data')
        const data = stored ? JSON.parse(stored) : null
        const bookmarks = data?.bookmarks || []
        const hasBookmarks =
          Boolean(data?.snapshot) ||
          (Array.isArray(bookmarks) && bookmarks.length > 0)
        setHasExistingBookmarks(hasBookmarks)

        // If we have bookmarks, initialize stores immediately and wait
        if (hasBookmarks) {
          setIsInitializing(true)
          if (!isMigrated()) {
            runMigration()
          }

          await Promise.all([
            useBookmarkStore.getState().initialize(),
            useViewStore.getState().loadViews(),
          ])
          setIsInitializing(false)
        }
      } catch (error) {
        logger.error('Error checking existing bookmarks', error)
        setHasExistingBookmarks(false)
        setIsInitializing(false)
      }
    }

    checkExistingBookmarks()
  }, [])

  // Watch for bookmark changes (e.g., when demo data is loaded)
  useEffect(() => {
    if (!isInitializing && hasExistingBookmarks !== null) {
      const hasBookmarks = bookmarks.length > 0
      if (hasBookmarks !== hasExistingBookmarks) {
        setHasExistingBookmarks(hasBookmarks)
      }
    }
  }, [bookmarks, hasExistingBookmarks, isInitializing])

  // Extension Detection: Check if Chrome extension is installed
  useEffect(() => {
    const checkExtensionInstalled = () => {
      const timeout = setTimeout(() => {
        // Extension didn't respond within 1 second
        useSettingsStore.getState().setExtensionInstalled(false)
        logger.debug('Extension detection: Not installed or not responding')
      }, 1000)

      const handleExtensionPing = (event: MessageEvent) => {
        if (
          event.data?.type === 'X_EXTENSION_READY' &&
          event.data?.source === 'x-bookmark-manager-extension'
        ) {
          protocol.current = event.data.protocol ?? 1
          clearTimeout(timeout)
          useSettingsStore.getState().setExtensionInstalled(true)
          logger.debug('Extension detection: Installed and ready')
          window.removeEventListener('message', handleExtensionPing)
        }
      }

      window.addEventListener('message', handleExtensionPing)

      // Send ping to extension
      window.postMessage(
        {
          type: 'X_CHECK_EXTENSION',
          source: 'x-bookmark-manager-app',
        },
        '*'
      )

      return () => {
        clearTimeout(timeout)
        window.removeEventListener('message', handleExtensionPing)
      }
    }

    const cleanup = checkExtensionInstalled()
    return cleanup
  }, [])

  useEffect(() => {
    if (localStorageService.getCorruptedStorage() !== null) {
      logger.warn('Extension import paused because saved data needs recovery')
      return
    }

    const urlParams = new URLSearchParams(window.location.search)
    if (urlParams.has('import')) {
      localStorageService.setHasBeenCleared(false)
      // Version 1.0 ignores even explicit sync requests after a file restore.
      if (localStorageService.getLastImportSource() === 'file')
        localStorageService.setLastImportSource(null)

      const timer = setTimeout(() => {
        window.postMessage(
          {
            type: 'X_REQUEST_SYNC',
            source: 'x-bookmark-manager-app',
          },
          '*'
        )
      }, 1500)

      return () => clearTimeout(timer)
    }
  }, [])

  // Phase 1: Listen for bookmark updates from Chrome extension
  useEffect(() => {
    const handleExtensionMessage = (event: MessageEvent) => {
      // Validate message source and type
      if (
        event.data?.type === 'X_BOOKMARKS_UPDATED' &&
        event.data?.source === 'x-bookmark-manager-extension'
      ) {
        const { count, showNotification = true } = event.data

        // Check if user recently cleared data - don't auto-load in that case
        if (localStorageService.getHasBeenCleared()) {
          logger.debug('Extension sync ignored: User cleared data')
          return
        }

        // Mark that this import came from the extension
        localStorageService.setLastImportSource('extension')

        // Reload bookmarks from localStorage without page reload
        Promise.all([
          useBookmarkStore.getState().initialize(),
          useViewStore.getState().loadViews(),
        ])
          .then(() => {
            // Show success toast notification (if enabled in settings)
            if (showNotification) {
              const message =
                count === 1
                  ? 'Imported 1 new bookmark from X/Twitter. Refreshing...'
                  : `Imported ${count} new bookmarks from X/Twitter. Refreshing...`

              toast.success(message, { duration: 2000 })
            }

            // Always refresh the page after sync (with or without notification)
            setTimeout(
              () => {
                sessionStorage.setItem('bookmarkhub-imported', 'yes')
                if (
                  new URLSearchParams(window.location.search).get('import') ===
                  'twitter'
                )
                  window.location.replace('/')
                else window.location.reload()
              },
              showNotification ? 2000 : 500
            )
          })
          .catch((error) => {
            logger.error('Error reloading stores after extension update', error)

            // Always show error toast (regardless of notification setting)
            toast.error(
              'Failed to load imported bookmarks. Please refresh the page.'
            )
          })
      }
    }

    window.addEventListener('message', handleExtensionMessage)
    return () => window.removeEventListener('message', handleExtensionMessage)
  }, [])

  // Auto-sync: Request bookmarks from extension when app opens
  useEffect(() => {
    if (localStorageService.getCorruptedStorage() !== null) {
      logger.warn('Auto-sync paused because saved bookmark data needs recovery')
      return
    }

    const autoSyncInterval =
      useSettingsStore.getState().extension.autoSyncInterval

    // Only auto-sync if not set to 'manual' or 'off'
    if (autoSyncInterval === 'manual' || autoSyncInterval === 'off') {
      logger.debug(`Auto-sync: Disabled (set to ${autoSyncInterval})`)
      return
    }

    // Check if user recently cleared data - don't auto-sync in that case
    if (localStorageService.getHasBeenCleared()) {
      logger.debug('Auto-sync: Disabled (user cleared data)')
      return
    }

    // Check if user recently imported from a file - don't auto-sync to prevent overwriting
    const lastImportSource = localStorageService.getLastImportSource()
    if (lastImportSource === 'file') {
      logger.debug(
        'Auto-sync: Disabled (user imported from file - preventing data overwrite)'
      )
      return
    }

    // Small delay to ensure extension is ready
    let cancel: (() => void) | undefined
    const sync = () => {
      if (protocol.current === 2) {
        if (
          new URLSearchParams(location.search).has('import') ||
          localStorageService.getLastImportSource() === 'file' ||
          localStorageService.getHasBeenCleared()
        )
          return
        cancel?.()
        cancel = requestImport(
          () => {},
          (reason) => {
            if (!reason.startsWith('No pending import')) toast.error(reason)
          },
          (summary) => {
            if (useSettingsStore.getState().extension.syncNotifications)
              toast.success(summary)
            void useBookmarkStore.getState().initialize()
            useViewStore.getState().loadViews()
          }
        )
        return
      }
      window.postMessage(
        {
          type: 'X_REQUEST_SYNC',
          source: 'x-bookmark-manager-app',
        },
        '*'
      )
      logger.debug('Auto-sync: Requested bookmarks from extension')
    }
    const timer = setTimeout(sync, 500)
    const minutes = { '5min': 5, '15min': 15, '30min': 30, '1hour': 60 }[
      autoSyncInterval
    ]
    const repeat = minutes ? setInterval(sync, minutes * 60000) : undefined
    return () => {
      clearTimeout(timer)
      clearInterval(repeat)
      cancel?.()
    }
  }, [])

  useEffect(() => {
    if (
      !hasExistingBookmarks ||
      isInitializing ||
      typeof indexedDB === 'undefined'
    )
      return
    const timer = setTimeout(() => {
      localStorageService
        .backup(true)
        .catch(() =>
          toast.error(
            'Automatic backup unavailable. Export a copy in Settings.'
          )
        )
    }, 1000)
    return () => clearTimeout(timer)
  }, [hasExistingBookmarks, isInitializing])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let active = true
    const refresh = async () => {
      if (!active) return
      const state = useBookmarkStore.getState()
      if (state.isLoading) {
        timer = setTimeout(refresh, 200)
        return
      }
      await state.loadBookmarks()
      useViewStore.getState().loadViews()
    }
    const changed = (event: StorageEvent) => {
      if (
        event.key === 'x-bookmark-manager-data' &&
        event.oldValue &&
        event.newValue
      ) {
        try {
          const old = JSON.parse(event.oldValue),
            next = JSON.parse(event.newValue)
          if (
            old.snapshot === next.snapshot &&
            old.metadata?.lastUpdate === next.metadata?.lastUpdate &&
            !old.bookmarks?.length &&
            !next.bookmarks?.length
          )
            return
        } catch {
          return
        }
      } else if (
        event.key !== null &&
        event.key !== 'x-bookmark-manager-data' &&
        event.key !== 'bookmarkhub_views'
      )
        return
      clearTimeout(timer)
      timer = setTimeout(refresh, 120)
    }
    window.addEventListener('storage', changed)
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener('storage', changed)
    }
  }, [])

  // Validate bookmarks on app open
  useEffect(() => {
    // Only validate if we have existing bookmarks
    if (hasExistingBookmarks === true) {
      const timer = setTimeout(() => {
        const validateAllBookmarks =
          useBookmarkStore.getState().validateAllBookmarks
        validateAllBookmarks().catch((error) => {
          logger.error('Failed to validate bookmarks on startup', error)
        })
      }, 2000) // Delay to allow other initialization to complete

      return () => clearTimeout(timer)
    }
  }, [hasExistingBookmarks])

  // Show loading when:
  // 1. Still checking localStorage (hasExistingBookmarks === null)
  // 2. Initializing stores (isInitializing === true)
  // 3. Loading bookmarks (isLoading)
  const showLoading =
    hasExistingBookmarks === null ||
    isInitializing ||
    (hasExistingBookmarks === true && isLoading)

  return {
    isLoading: showLoading,
    error,
    hasExistingBookmarks,
    hasCorruptedStorage,
  }
}
