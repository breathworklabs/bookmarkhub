import type { StoreSet, StoreGet } from '@/store/bookmark/types'
import { localStorageService } from '@/lib/localStorage'
import { sanitizeBookmark, validateImportData } from '@/lib/dataValidation'
import {
  transformXBookmarks,
  validateXBookmarkData,
  type XBookmarkData,
} from '@/lib/xBookmarkTransform'
import { downloadFile } from '@/lib/exportFormats'
import { trackOperationPerformance } from '@/lib/performance'
import { logger } from '@/lib/logger'
import { mockBookmarks } from '@/data/mockBookmarks'
import { useSettingsStore } from '@/store/settingsStore'
import { handleStoreError } from '@/store/utils/handleStoreError'

export const createDataManagementActions = (set: StoreSet, get: StoreGet) => ({
  exportBookmarks: async () => {
    try {
      const date = new Date().toISOString().split('T')[0]

      const data = await localStorageService.exportData()
      const jsonContent = JSON.stringify(data, null, 2)
      downloadFile(jsonContent, `x-bookmarks-${date}.json`, 'application/json')
    } catch (error) {
      logger.error('Export failed', error)
      throw error
    }
  },

  importBookmarks: async (file: File) => {
    const startTime = Date.now()
    try {
      set({ isLoading: true, error: null }, false, 'importBookmarks:start')

      const text = await file.text()
      const data = JSON.parse(text)

      if (!Array.isArray(data?.bookmarks))
        throw new Error('Select a BookmarkHub backup containing bookmarks.')
      const validation = validateImportData(data)
      if (!validation.valid) {
        throw new Error(`Invalid import data: ${validation.errors.join(', ')}`)
      }

      await localStorageService.importData(data)
      if (useSettingsStore.getState().isDemoMode)
        useSettingsStore.getState().setDemoMode(false)
      if (data.views) {
        const { useViewStore } = await import('@/store/viewStore')
        useViewStore.getState().loadViews()
      }
      if (data.tagCategories) {
        const { useTagCategoriesStore } =
          await import('@/store/tagCategoriesStore')
        await useTagCategoriesStore.persist.rehydrate()
      }
      if (data.settings) {
        await useSettingsStore.persist.rehydrate()
      }
      await get().loadBookmarks()

      localStorageService.setHasBeenCleared(false)

      localStorageService.setLastImportSource('file')

      const importedCount = data.bookmarks?.length || 0
      trackOperationPerformance('bookmark_import', startTime, {
        count: importedCount,
      })
    } catch (error) {
      logger.error('Import failed', error)
      throw error
    } finally {
      set({ isLoading: false }, false, 'importBookmarks:complete')
    }
  },

  importXBookmarks: async (data: XBookmarkData[], limit?: number) => {
    try {
      set({ isLoading: true, error: null }, false, 'importXBookmarks:start')

      const validation = validateXBookmarkData(data)
      if (!validation.valid) {
        throw new Error(
          `Invalid X bookmark data: ${validation.errors.join(', ')}`
        )
      }

      if (useSettingsStore.getState().isDemoMode) {
        useSettingsStore.getState().setDemoMode(false)
        await localStorageService.clearAllData()
      }

      const transformedBookmarks = transformXBookmarks(data, limit)
      const failedImports: string[] = []
      let importedCount = 0

      for (const bookmark of transformedBookmarks) {
        try {
          const sanitized = sanitizeBookmark(bookmark)
          if (sanitized) {
            await localStorageService.createBookmark(sanitized)
            importedCount++
          } else {
            failedImports.push(`${bookmark.title}: invalid bookmark data`)
          }
        } catch (error) {
          const reason =
            error instanceof Error ? error.message : 'Unknown error'
          failedImports.push(`${bookmark.title}: ${reason}`)
          logger.warn(`Failed to import bookmark: ${bookmark.title}`, error)
        }
      }

      // Reload even after a partial import so the UI reflects bookmarks that
      // were successfully persisted before another write failed.
      await get().loadBookmarks()

      if (failedImports.length > 0) {
        if (importedCount > 0) {
          localStorageService.setHasBeenCleared(false)
          localStorageService.setLastImportSource('extension')
        }

        const details = failedImports.slice(0, 3).join('; ')
        const remaining = failedImports.length - 3
        const suffix = remaining > 0 ? `; and ${remaining} more` : ''
        throw new Error(
          `Imported ${importedCount} of ${transformedBookmarks.length} bookmarks. ${failedImports.length} failed: ${details}${suffix}`
        )
      }

      localStorageService.setHasBeenCleared(false)

      localStorageService.setLastImportSource('extension')
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Imported ')) {
        logger.warn(error.message, error, { notify: true })
        handleStoreError(set, error, 'importXBookmarks')
      } else {
        handleStoreError(set, error, 'importXBookmarks', { notify: true })
      }
      throw error
    } finally {
      set({ isLoading: false }, false, 'importXBookmarks:complete')
    }
  },

  clearAllData: async () => {
    try {
      set({ isLoading: true, error: null }, false, 'clearAllData:start')

      await localStorageService.clearAllData()

      localStorageService.setHasBeenCleared(true)

      set(
        {
          bookmarks: [],
          selectedTags: [],
          searchQuery: '',
          activeTab: 0,
          selectedBookmarks: [],
          activeSidebarItem: 'All Bookmarks',
        },
        false,
        'clearAllData:success'
      )
    } catch (error) {
      handleStoreError(set, error, 'clearAllData', { notify: true })
    } finally {
      set({ isLoading: false }, false, 'clearAllData:complete')
    }
  },

  loadDemoData: async () => {
    try {
      set({ isLoading: true, error: null }, false, 'loadDemoData:start')

      logger.info('Loading demo data...')

      const demoBookmarks = mockBookmarks

      logger.info('Persisting demo bookmarks to localStorage...')
      for (const bookmark of demoBookmarks) {
        try {
          await localStorageService.createBookmark(bookmark)
        } catch (error) {
          logger.warn(
            `Failed to persist demo bookmark: ${bookmark.title}`,
            error
          )
        }
      }

      set(
        {
          bookmarks: demoBookmarks,
          selectedTags: [],
          searchQuery: '',
          activeTab: 0,
          selectedBookmarks: [],
          isLoading: false,
        },
        false,
        'loadDemoData:success'
      )

      get().calculateFilterOptions()

      const { useViewStore } = await import('@/store/viewStore')
      useViewStore.getState().loadViews()

      localStorageService.setHasBeenCleared(false)

      useSettingsStore.getState().setDemoMode(true)
      useSettingsStore.getState().setShowDemoInfoModal(true)

      const source = demoBookmarks === mockBookmarks ? 'static' : 'live'
      get().addActivityLog(
        'Loaded demo data',
        `${demoBookmarks.length} ${source} sample bookmarks`
      )

      logger.info(
        `Demo mode activated with ${demoBookmarks.length} ${source} bookmarks`
      )
    } catch (error) {
      handleStoreError(set, error, 'loadDemoData', {
        isLoading: false,
        notify: true,
      })
    }
  },

  exitDemoMode: () => {
    useSettingsStore.getState().setDemoMode(false)
    set(
      {
        bookmarks: [],
        selectedTags: [],
        searchQuery: '',
        activeTab: 0,
        selectedBookmarks: [],
      },
      false,
      'exitDemoMode'
    )
    logger.info('Demo mode deactivated')
  },
})
