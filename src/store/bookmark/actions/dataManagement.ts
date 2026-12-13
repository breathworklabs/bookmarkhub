import { readImportFile } from '@/lib/importFile'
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

      const data = await readImportFile(file)

      if (!Array.isArray(data?.bookmarks))
        throw new Error('Select a BookmarkHub backup containing bookmarks.')
      const validation = validateImportData(data)
      if (!validation.valid) {
        throw new Error(`Invalid import data: ${validation.errors.join(', ')}`)
      }

      await localStorageService.importData(
        data as Parameters<typeof localStorageService.importData>[0]
      )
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
      const restored = await localStorageService.getBookmarks()
      set({ bookmarks: restored }, false, 'importBookmarks:reload')
      get().calculateFilterOptions()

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

      const transformed = transformXBookmarks(data, limit)
      if (!transformed.length) throw new Error('No bookmarks to import.')
      const items = transformed.map((bookmark, index) => {
        const item = sanitizeBookmark(bookmark)
        if (!item)
          throw new Error(
            'Invalid bookmark ' + (index + 1) + '. No changes saved.'
          )
        return item
      })
      const settings = useSettingsStore.getState()
      const bookmarks = await localStorageService.appendBatch(
        items,
        settings.isDemoMode
      )
      if (settings.isDemoMode) settings.setDemoMode(false)
      set({ bookmarks }, false, 'importXBookmarks:reload')
      get().calculateFilterOptions()
      localStorageService.setHasBeenCleared(false)
      localStorageService.setLastImportSource('file')
    } catch (error) {
      logger.error('Import failed', error)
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
      throw error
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
