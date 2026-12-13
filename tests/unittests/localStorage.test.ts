import { describe, it, expect, vi, beforeEach } from 'vitest'
import { LocalStorageService } from '../../src/lib/localStorage'
import type { BookmarkInsert } from '../../src/types/bookmark'

// Mock localStorage with consolidated storage support
let mockStorage: any = {}

const localStorageMock = {
  getItem: vi.fn((key: string) => {
    return mockStorage[key] || null
  }),
  setItem: vi.fn((key: string, value: string) => {
    mockStorage[key] = value
  }),
  removeItem: vi.fn((key: string) => {
    delete mockStorage[key]
  }),
  clear: vi.fn(() => {
    mockStorage = {}
  }),
}

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
})

// Helper to create consolidated storage format
const createConsolidatedStorage = (overrides: any = {}) => {
  const defaultStorage = {
    bookmarks: [],
    collections: [],
    bookmarkCollections: [],
    settings: {
      theme: 'dark',
      viewMode: 'grid',
      defaultSort: 'newest',
      showMetrics: true,
      compactMode: false,
      autoBackup: true,
      exportFormat: 'json',
      defaultCollection: null,
      duplicateHandling: 'skip',
    },
    metadata: {
      version: '1.0.0',
      totalBookmarks: 0,
      createdAt: new Date().toISOString(),
      lastUpdate: new Date().toISOString(),
    },
    version: '2.0.0',
    ...overrides,
  }
  return JSON.stringify(defaultStorage)
}

describe('LocalStorageService', () => {
  let service: LocalStorageService

  const sampleBookmark: BookmarkInsert = {
    user_id: 'ae879c80-f3fc-4e05-a837-384e4b9bfb28',
    title: 'Test Bookmark',
    url: 'https://example.com',
    description: 'This is a test bookmark',
    content: 'This is a test bookmark',
    author: 'Test Author',
    domain: 'example.com',
    source_platform: 'manual',
    engagement_score: 10,
    is_starred: false,
    is_read: false,
    is_archived: false,
    is_shared: false,
    tags: ['test', 'bookmark'],
    collections: ['uncategorized'],
  }

  beforeEach(() => {
    // Reset all mocks including return values
    localStorageMock.getItem.mockReset()
    localStorageMock.setItem.mockReset()
    localStorageMock.removeItem.mockReset()
    localStorageMock.clear.mockReset()

    // Restore original implementations
    localStorageMock.getItem.mockImplementation(
      (key: string) => mockStorage[key] || null
    )
    localStorageMock.setItem.mockImplementation(
      (key: string, value: string) => {
        mockStorage[key] = value
      }
    )
    localStorageMock.removeItem.mockImplementation((key: string) => {
      delete mockStorage[key]
    })
    localStorageMock.clear.mockImplementation(() => {
      mockStorage = {}
    })

    mockStorage = {}
    // Initialize with default consolidated storage
    mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage()
    service = new LocalStorageService()
  })

  describe('Legacy storage migration', () => {
    const legacyBookmark = {
      id: 7,
      ...sampleBookmark,
      is_deleted: false,
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
    }

    beforeEach(() => {
      delete mockStorage['x-bookmark-manager-data']
      mockStorage['x-bookmark-manager-bookmarks'] = JSON.stringify([
        legacyBookmark,
      ])
    })

    it('keeps legacy data when writing consolidated storage fails', async () => {
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'x-bookmark-manager-data') {
          throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
        }
        mockStorage[key] = value
      })

      await expect(service.getBookmarks()).rejects.toThrow(
        'Failed to migrate legacy storage'
      )

      expect(mockStorage['x-bookmark-manager-bookmarks']).toBeDefined()
      expect(mockStorage['x-bookmark-manager-data']).toBeUndefined()
      expect(localStorageMock.removeItem).not.toHaveBeenCalledWith(
        'x-bookmark-manager-bookmarks'
      )
    })

    it('retries a transient migration failure before applying a write', async () => {
      let failMigrationWrite = true
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'x-bookmark-manager-data' && failMigrationWrite) {
          failMigrationWrite = false
          throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
        }
        mockStorage[key] = value
      })

      await expect(service.createBookmark(sampleBookmark)).rejects.toThrow(
        'Failed to migrate legacy storage'
      )
      expect(mockStorage['x-bookmark-manager-bookmarks']).toBeDefined()

      await expect(
        service.createBookmark(sampleBookmark)
      ).resolves.toMatchObject({ title: sampleBookmark.title })
      await expect(service.getBookmarks()).resolves.toHaveLength(2)
      expect(
        JSON.parse(mockStorage['x-bookmark-manager-data']).bookmarks
      ).toEqual(expect.arrayContaining([legacyBookmark]))
    })

    it('clears an unverified destination and retries from the legacy copy', async () => {
      let mismatchMigrationWrite = true
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'x-bookmark-manager-data' && mismatchMigrationWrite) {
          mismatchMigrationWrite = false
          mockStorage[key] = '{stale partial data'
          return
        }
        mockStorage[key] = value
      })

      await expect(service.getBookmarks()).rejects.toThrow(
        'Consolidated storage did not match migrated data'
      )

      expect(mockStorage['x-bookmark-manager-data']).toBeUndefined()
      expect(mockStorage['x-bookmark-manager-bookmarks']).toBeDefined()

      await expect(
        service.createBookmark(sampleBookmark)
      ).resolves.toMatchObject({ title: sampleBookmark.title })
      await expect(service.getBookmarks()).resolves.toHaveLength(2)
      expect(
        JSON.parse(mockStorage['x-bookmark-manager-data']).bookmarks
      ).toEqual(expect.arrayContaining([legacyBookmark]))
    })

    it('removes legacy keys only after the consolidated data is persisted', async () => {
      await expect(service.getBookmarks()).resolves.toHaveLength(1)

      expect(
        JSON.parse(mockStorage['x-bookmark-manager-data']).bookmarks
      ).toEqual([legacyBookmark])
      expect(mockStorage['x-bookmark-manager-bookmarks']).toBeUndefined()
    })
  })

  describe('Bookmark Operations', () => {
    it('should create a new bookmark', async () => {
      const result = await service.createBookmark(sampleBookmark)

      expect(result).toMatchObject({
        ...sampleBookmark,
        id: 1,
      })
      expect(result.created_at).toBeDefined()
      expect(result.updated_at).toBeDefined()
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'x-bookmark-manager-data',
        expect.any(String)
      )
      expect(
        JSON.parse(mockStorage['x-bookmark-manager-data']).metadata
          .totalBookmarks
      ).toBe(1)
      expect(
        localStorageMock.setItem.mock.calls.filter(
          ([key]) => key === 'x-bookmark-manager-data'
        )
      ).toHaveLength(1)
    })

    it('does not persist a bookmark when its consolidated write fails', async () => {
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'x-bookmark-manager-data') {
          throw new Error('QuotaExceededError')
        }
        mockStorage[key] = value
      })

      await expect(service.createBookmark(sampleBookmark)).rejects.toThrow(
        'Failed to save bookmark to localStorage'
      )
      expect(await service.getBookmarks()).toHaveLength(0)
    })

    it('should load bookmarks from localStorage', async () => {
      const existingBookmarks = [
        {
          id: 1,
          ...sampleBookmark,
          is_deleted: false,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
      ]

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: existingBookmarks,
      })

      const result = await service.getBookmarks()

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject(sampleBookmark)
    })

    it('should return empty array when no bookmarks exist', async () => {
      localStorageMock.getItem.mockReturnValue(null)

      const result = await service.getBookmarks()

      expect(result).toEqual([])
    })

    it('should update a bookmark', async () => {
      const existingBookmarks = [
        {
          id: 1,
          ...sampleBookmark,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
      ]

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: existingBookmarks,
      })
      localStorageMock.setItem.mockReturnValue(undefined)

      const updates = { title: 'Updated Title', is_starred: true }
      const result = await service.updateBookmark(1, updates)

      expect(result.title).toBe('Updated Title')
      expect(result.is_starred).toBe(true)
      expect(result.updated_at).not.toBe('2024-01-01T00:00:00Z')
    })

    it('should delete a bookmark', async () => {
      const existingBookmarks = [
        {
          id: 1,
          ...sampleBookmark,
          is_deleted: false,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
        {
          id: 2,
          ...sampleBookmark,
          title: 'Second Bookmark',
          is_deleted: false,
          created_at: '2024-01-02T00:00:00Z',
          updated_at: '2024-01-02T00:00:00Z',
        },
      ]

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: existingBookmarks,
      })
      localStorageMock.setItem.mockReturnValue(undefined)

      await service.deleteBookmark(1)

      // Verify setItem was called with the filtered bookmarks
      const setItemCall = localStorageMock.setItem.mock.calls.find(
        (call) => call[0] === 'x-bookmark-manager-data'
      )
      expect(setItemCall).toBeDefined()

      const savedData = JSON.parse(setItemCall![1])
      expect(savedData.bookmarks).toHaveLength(1)
      expect(savedData.bookmarks[0].id).toBe(2)
    })

    it('should toggle bookmark star status', async () => {
      const existingBookmarks = [
        {
          id: 1,
          ...sampleBookmark,
          isStarred: false,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
      ]

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: existingBookmarks,
      })
      localStorageMock.setItem.mockReturnValue(undefined)

      const result = await service.toggleBookmarkStar(1)

      expect(result.is_starred).toBe(true)
    })

    it('should search bookmarks by query', async () => {
      const existingBookmarks = [
        {
          id: 1,
          title: 'React Tutorial',
          content: 'Learn React hooks and components',
          author: 'React Team',
          domain: 'reactjs.org',
          url: 'https://reactjs.org/tutorial',
          tags: ['react', 'tutorial'],
          is_starred: false,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
        {
          id: 2,
          user_id: 'ae879c80-f3fc-4e05-a837-384e4b9bfb28',
          title: 'Vue.js Guide',
          url: 'https://vuejs.org/guide',
          description: 'Getting started with Vue.js',
          content: 'Getting started with Vue.js',
          author: 'Vue Team',
          domain: 'vuejs.org',
          source_platform: 'manual',
          engagement_score: 8,
          is_starred: false,
          is_read: false,
          is_archived: false,
          tags: ['vue', 'tutorial'],
          created_at: '2024-01-02T00:00:00Z',
          updated_at: '2024-01-02T00:00:00Z',
        },
      ]

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: existingBookmarks,
      })

      const reactResults = await service.searchBookmarks('react')
      expect(reactResults).toHaveLength(1)
      expect(reactResults[0].title).toBe('React Tutorial')

      const tutorialResults = await service.searchBookmarks('tutorial')
      expect(tutorialResults).toHaveLength(2)

      const emptyResults = await service.searchBookmarks('')
      expect(emptyResults).toHaveLength(2)
    })

    it('should get starred bookmarks', async () => {
      const existingBookmarks = [
        {
          id: 1,
          ...sampleBookmark,
          title: 'Starred Bookmark',
          is_starred: true,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
        {
          id: 2,
          ...sampleBookmark,
          title: 'Regular Bookmark',
          is_starred: false,
          created_at: '2024-01-02T00:00:00Z',
          updated_at: '2024-01-02T00:00:00Z',
        },
      ]

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: existingBookmarks,
      })

      const result = await service.getStarredBookmarks()

      expect(result).toHaveLength(1)
      expect(result[0].title).toBe('Starred Bookmark')
    })
  })

  // Settings operations removed - now managed by settingsStore
  // describe('Settings Operations', () => { ... })

  describe('Export/Import Operations', () => {
    it('should export all data', async () => {
      const bookmarks = [
        {
          id: 1,
          ...sampleBookmark,
          created_at: '2024-01-01T00:00:00Z',
          updated_at: '2024-01-01T00:00:00Z',
        },
      ]
      const metadata = {
        version: '1.0.0',
        totalBookmarks: 1,
        createdAt: '2024-01-01T00:00:00Z',
        lastUpdate: '2024-01-01T00:00:00Z',
      }

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks,
        metadata,
      })

      const result = await service.exportData()

      expect(result.bookmarks).toHaveLength(1)
      expect(result.metadata).toMatchObject(metadata)
      expect(result.exportedAt).toBeDefined()
      expect(result.version).toBeDefined()
    })

    it('includes views, tag categories, and durable settings in backups', async () => {
      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        extensionSettings: {
          state: {
            extension: { defaultTags: ['work'] },
            display: { theme: 'light' },
            privacy: { searchHistoryEnabled: false },
            onboarding: { checklistDismissed: true },
          },
          version: 0,
        },
      })
      mockStorage.bookmarkhub_views = JSON.stringify([{ id: 'custom-view' }])
      mockStorage['tag-categories-storage'] = JSON.stringify({
        state: {
          categories: [{ id: 'work', name: 'Work', color: '#000000' }],
          tagCategoryMappings: { engineering: 'work' },
        },
        version: 1,
      })

      const result = await service.exportData()

      expect(result.version).toBe('3.0.0')
      expect(result.views).toEqual([{ id: 'custom-view' }])
      expect(result.tagCategories).toEqual({
        categories: [{ id: 'work', name: 'Work', color: '#000000' }],
        tagCategoryMappings: { engineering: 'work' },
      })
      expect(result.settings).toEqual({
        extension: { defaultTags: ['work'] },
        display: { theme: 'light' },
        privacy: { searchHistoryEnabled: false },
      })
      expect(result.settings).not.toHaveProperty('onboarding')
    })

    it('restores optional backup data and leaves it untouched for legacy files', async () => {
      mockStorage.bookmarkhub_views = JSON.stringify([{ id: 'existing-view' }])
      mockStorage['tag-categories-storage'] = JSON.stringify({
        state: { categories: [], tagCategoryMappings: {} },
        version: 1,
      })
      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        appState: {
          hasBeenCleared: true,
          lastImportSource: 'extension',
          lastImportTimestamp: '2024-01-01T00:00:00Z',
        },
        extensionSettings: {
          state: {
            extension: { defaultTags: ['old'], customFlag: true },
            display: { theme: 'light', customDisplayField: 'kept' },
            privacy: { searchHistoryEnabled: true },
            onboarding: { checklistDismissed: true },
            hasSeenSplash: true,
          },
          version: 7,
        },
      })

      await service.importData({ bookmarks: [] })
      expect(JSON.parse(mockStorage.bookmarkhub_views)).toEqual([
        { id: 'existing-view' },
      ])
      expect(
        JSON.parse(mockStorage['tag-categories-storage']).state.categories
      ).toEqual([])

      await service.importData({
        views: [{ id: 'restored-view' }],
        tagCategories: {
          categories: [{ id: 'personal', name: 'Personal', color: '#ffffff' }],
          tagCategoryMappings: { family: 'personal' },
        },
        settings: {
          extension: { defaultTags: ['restored'] },
          display: { theme: 'dark' },
          privacy: { analyticsEnabled: false },
        },
      })

      expect(JSON.parse(mockStorage.bookmarkhub_views)).toEqual([
        { id: 'restored-view' },
      ])
      expect(JSON.parse(mockStorage['tag-categories-storage']).state).toEqual({
        categories: [{ id: 'personal', name: 'Personal', color: '#ffffff' }],
        tagCategoryMappings: { family: 'personal' },
      })
      const saved = JSON.parse(mockStorage['x-bookmark-manager-data'])
      expect(saved.extensionSettings.state).toMatchObject({
        extension: { defaultTags: ['restored'], customFlag: true },
        display: { theme: 'dark' },
        privacy: { analyticsEnabled: false, searchHistoryEnabled: true },
        onboarding: { checklistDismissed: true },
        hasSeenSplash: true,
      })
      expect(saved.extensionSettings.version).toBe(7)
      expect(saved.appState).toEqual({
        hasBeenCleared: true,
        lastImportSource: 'extension',
        lastImportTimestamp: '2024-01-01T00:00:00Z',
      })

      service.setHasBeenCleared(false)
      service.setLastImportSource('file')
      const extensionVisibleData = JSON.parse(
        mockStorage['x-bookmark-manager-data']
      )
      expect(extensionVisibleData.appState).toMatchObject({
        hasBeenCleared: false,
        lastImportSource: 'file',
      })
      expect(extensionVisibleData.bookmarks).toEqual([])
      expect(extensionVisibleData.extensionSettings.state.extension).toEqual({
        defaultTags: ['restored'],
        customFlag: true,
      })
    })

    it('rolls back all storage keys if a later backup write fails', async () => {
      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: [{ id: 1, title: 'Existing' }],
      })
      mockStorage.bookmarkhub_views = JSON.stringify([{ id: 'existing-view' }])
      mockStorage['tag-categories-storage'] = JSON.stringify({
        state: { categories: [{ id: 'old' }], tagCategoryMappings: {} },
        version: 1,
      })
      const originalSnapshot = { ...mockStorage }

      const setItem = localStorageMock.setItem.getMockImplementation()
      let failed = false
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'tag-categories-storage' && !failed) {
          failed = true
          throw new Error('simulated storage failure')
        }
        setItem?.(key, value)
      })

      await expect(
        service.importData({
          bookmarks: [],
          views: [{ id: 'new-view' }],
          tagCategories: {
            categories: [{ id: 'new', name: 'New', color: '#ffffff' }],
            tagCategoryMappings: {},
          },
        })
      ).rejects.toThrow('The previous data was restored')

      expect(mockStorage).toEqual(originalSnapshot)
    })

    it('checks the consolidated bookmark and metadata write', async () => {
      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: [{ id: 1, title: 'Existing' }],
      })
      const originalSnapshot = { ...mockStorage }
      const setItem = localStorageMock.setItem.getMockImplementation()
      let failed = false
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'x-bookmark-manager-data' && !failed) {
          failed = true
          throw new Error('simulated consolidated storage failure')
        }
        setItem?.(key, value)
      })

      await expect(
        service.importData({
          bookmarks: [],
          metadata: {
            version: '1.0.0',
            totalBookmarks: 0,
            createdAt: '2024-01-01T00:00:00Z',
            lastUpdate: '2024-01-01T00:00:00Z',
          },
        })
      ).rejects.toThrow('Failed to save bookmarks, metadata, or settings')

      expect(mockStorage).toEqual(originalSnapshot)
    })

    it('reports when rollback cannot restore a changed key', async () => {
      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        bookmarks: [{ id: 1, title: 'Existing' }],
      })
      mockStorage.bookmarkhub_views = JSON.stringify([{ id: 'existing-view' }])
      const setItem = localStorageMock.setItem.getMockImplementation()
      let viewWrites = 0
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'bookmarkhub_views' && ++viewWrites === 2) {
          throw new Error('simulated rollback failure')
        }
        if (key === 'tag-categories-storage') {
          throw new Error('simulated later write failure')
        }
        setItem?.(key, value)
      })

      await expect(
        service.importData({
          views: [{ id: 'new-view' }],
          tagCategories: {
            categories: [{ id: 'new', name: 'New', color: '#ffffff' }],
            tagCategoryMappings: {},
          },
        })
      ).rejects.toThrow('Partial restore may remain')
    })

    it('should import data', async () => {
      // Start fresh - remove existing storage
      delete mockStorage['x-bookmark-manager-data']

      const importData = {
        bookmarks: [
          {
            id: 1,
            ...sampleBookmark,
            is_deleted: false,
            created_at: '2024-01-01T00:00:00Z',
            updated_at: '2024-01-01T00:00:00Z',
          },
        ],
        settings: {
          theme: 'light' as const,
          viewMode: 'list' as const,
          defaultSort: 'title' as const,
          showMetrics: false,
          compactMode: true,
          autoBackup: false,
          exportFormat: 'csv' as const,
          defaultCollection: null,
          duplicateHandling: 'skip' as const,
        },
      }

      await service.importData(importData)

      // Verify consolidated storage was saved
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'x-bookmark-manager-data',
        expect.any(String)
      )

      // Verify the saved data contains expected bookmarks with primaryCollection
      const savedCalls = localStorageMock.setItem.mock.calls.filter(
        (call) => call[0] === 'x-bookmark-manager-data'
      )
      expect(savedCalls.length).toBeGreaterThan(0)

      const lastSave = savedCalls[savedCalls.length - 1]
      const savedData = JSON.parse(lastSave[1])

      expect(savedData.bookmarks).toBeDefined()
      expect(savedData.bookmarks[0]).toMatchObject({
        ...importData.bookmarks[0],
        primaryCollection: 'uncategorized',
      })
      // Settings are now managed by settingsStore, not in consolidated storage
    })

    it('should report when imported bookmarks cannot be saved', async () => {
      localStorageMock.setItem.mockImplementation((key, value) => {
        if (key === 'x-bookmark-manager-data') {
          throw new Error('QuotaExceededError')
        }
        mockStorage[key] = value
      })

      await expect(service.importData({ bookmarks: [] })).rejects.toThrow(
        'Failed to import data: Failed to save bookmarks, metadata, or settings'
      )
    })
  })

  describe('Error Handling', () => {
    it('should handle localStorage errors gracefully', async () => {
      localStorageMock.getItem.mockImplementation(() => {
        throw new Error('localStorage not available')
      })

      await expect(service.getBookmarks()).rejects.toThrow(
        'localStorage not available'
      )
      await expect(service.createBookmark(sampleBookmark)).rejects.toThrow(
        'localStorage not available'
      )
    })

    it('should handle JSON parse errors', async () => {
      localStorageMock.getItem.mockReturnValue('invalid json')

      await expect(service.getBookmarks()).rejects.toThrow(
        'BookmarkHub storage is corrupted'
      )
    })

    it('preserves unreadable consolidated data and exposes a recovery copy', async () => {
      const originalData = '{broken data from extension'
      mockStorage['x-bookmark-manager-data'] = originalData

      expect(service.getCorruptedStorage()).toBe(originalData)
      await expect(service.createBookmark(sampleBookmark)).rejects.toThrow()
      expect(mockStorage['x-bookmark-manager-data']).toBe(originalData)
    })

    it('does not classify a valid consolidated document as corrupted', () => {
      expect(service.getCorruptedStorage()).toBeNull()
    })

    it('classifies parseable JSON with an invalid storage shape as corrupted', () => {
      mockStorage['x-bookmark-manager-data'] = '{}'

      expect(service.getCorruptedStorage()).toBe('{}')
      expect(mockStorage['x-bookmark-manager-data']).toBe('{}')
    })

    it('should throw error when bookmark not found for update', async () => {
      localStorageMock.getItem.mockReturnValue(
        createConsolidatedStorage({ bookmarks: [] })
      )
      await expect(
        service.updateBookmark(999, { title: 'Updated' })
      ).rejects.toThrow('Bookmark with id 999 not found')
    })

    it('should throw error when bookmark not found for delete', async () => {
      localStorageMock.getItem.mockReturnValue(
        createConsolidatedStorage({ bookmarks: [] })
      )
      await expect(service.deleteBookmark(999)).rejects.toThrow(
        'Bookmark with id 999 not found'
      )
    })
  })

  describe('Storage Information', () => {
    it('should provide storage information', async () => {
      const metadata = {
        version: '1.0.0',
        totalBookmarks: 0,
        createdAt: '2024-01-01T00:00:00Z',
        lastUpdate: '2024-01-01T00:00:00Z',
      }

      mockStorage['x-bookmark-manager-data'] = createConsolidatedStorage({
        metadata,
      })

      const result = await service.getStorageInfo()

      expect(result).toMatchObject({
        isAvailable: true,
        usedSpace: expect.any(Number),
        totalBookmarks: 0,
        lastUpdate: expect.any(String),
      })
    })
  })
})

it('round trips the demo through JSON, validation and restore', async () => {
  const { mockBookmarks } = await import('../../src/data/mockBookmarks')
  const { validateImportData } = await import('../../src/lib/dataValidation')
  mockStorage = {}
  const db = new LocalStorageService()
  for (const row of mockBookmarks) await db.createBookmark(row)
  const backup = JSON.parse(JSON.stringify(await db.exportData()))
  expect(backup.bookmarks).toHaveLength(mockBookmarks.length)
  expect(validateImportData(backup).errors).toEqual([])
  await db.clearAllData()
  await db.importData(backup)
  expect(await db.getBookmarks()).toEqual(backup.bookmarks)
})

it('retains both independent edits and serializes read-modify-write operations', async () => {
  const { mockBookmarks } = await import('../../src/data/mockBookmarks')
  mockStorage = {}
  const db = new LocalStorageService()
  await db.importData({ bookmarks: mockBookmarks.slice(0, 2) })
  await Promise.all([
    db.updateBookmark(1, { title: 'first edit' }),
    db.updateBookmark(2, { title: 'second edit' }),
  ])
  const rows = (await db.getBookmarks()).sort((a, b) => a.id - b.id)
  expect(rows.map((row) => row.title)).toEqual(['first edit', 'second edit'])
  await Promise.all([db.toggleBookmarkStar(1), db.toggleBookmarkStar(1)])
  expect(
    (await db.getBookmarks()).find((row) => row.id === 1)?.is_starred
  ).toBe(rows[0].is_starred)
})
