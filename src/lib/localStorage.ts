/**
 * Local Storage Service for X Bookmark Manager
 * Privacy-focused bookmark storage using browser localStorage
 */

import type {
  Bookmark,
  BookmarkInsert as BookmarkInsertType,
  AppMetadata,
} from '@/types/bookmark'

import { logger } from './logger'

// Single storage key for consolidated structure
const STORAGE_KEY = 'x-bookmark-manager-data'

// Legacy keys for migration
const LEGACY_STORAGE_KEYS = {
  BOOKMARKS: 'x-bookmark-manager-bookmarks',
  COLLECTIONS: 'x-bookmark-manager-collections',
  BOOKMARK_COLLECTIONS: 'x-bookmark-manager-bookmark-collections',
  SETTINGS: 'x-bookmark-manager-settings',
  METADATA: 'x-bookmark-manager-metadata',
} as const

// Consolidated storage structure
interface ConsolidatedStorage {
  bookmarks: StoredBookmark[]
  metadata: AppMetadata
  uiPreferences?: {
    columnWidths?: {
      author: number
      domain: number
      tags: number
      date: number
    }
  }
  consent?: 'accepted' | 'rejected' | null
  extensionSettings?: Record<string, unknown> // Extension/display/privacy settings from settingsStore
  appState?: {
    hasBeenCleared?: boolean
    lastImportSource?: 'file' | 'extension' | null
    lastImportTimestamp?: string
  }
  version: string
  // settings is deprecated - migrated to extensionSettings
}

// Types for localStorage data
// Use imported types from src/types for single source of truth
export type StoredBookmark = Bookmark

export type BookmarkInsert = BookmarkInsertType

export interface CollectionInsert {
  name: string
  description?: string
  parentId?: string | null
  color?: string
  icon?: string
  isPrivate?: boolean
  isDefault?: boolean
  isSmartCollection?: boolean
  smartCriteria?: { type: string; value?: string; days?: number }
  userId?: string
  id?: string
}

// Settings and Metadata types are imported from src/types/bookmark.ts
// Using imported AppSettings and AppMetadata from '@/types/bookmark'

class LocalStorageService {
  private isAvailable(): boolean {
    try {
      const test = '__localStorage_test__'
      localStorage.setItem(test, test)
      localStorage.removeItem(test)
      return true
    } catch {
      return false
    }
  }

  // Type-safe boolean normalization helper
  private normalizeBoolean(value: unknown): boolean {
    if (typeof value === 'boolean') {
      return value
    }
    if (typeof value === 'string') {
      return value === 'true'
    }
    return false
  }

  // Get the entire consolidated storage
  private getStorage(): ConsolidatedStorage {
    if (!this.isAvailable()) {
      return this.getDefaultStorage()
    }

    try {
      const item = localStorage.getItem(STORAGE_KEY)
      if (item === null) {
        // Check if legacy data exists and migrate it
        const storage = this.migrateLegacyStorage()
        // Ensure it's saved (migration already saves, but this handles fresh installs)
        if (!localStorage.getItem(STORAGE_KEY)) {
          this.setStorage(storage)
        }
        return storage
      }
      return JSON.parse(item)
    } catch (error) {
      logger.error('Failed to parse localStorage:', error)
      return this.getDefaultStorage()
    }
  }

  // Set the entire consolidated storage
  private setStorage(data: ConsolidatedStorage): boolean {
    if (!this.isAvailable()) {
      logger.warn('localStorage is not available, cannot save data')
      return false
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
      return true
    } catch (error) {
      logger.error('Failed to save to localStorage:', error)
      return false
    }
  }

  // Get default storage structure
  private getDefaultStorage(): ConsolidatedStorage {
    return {
      bookmarks: [],
      metadata: {
        version: '1.0.0',
        totalBookmarks: 0,
        createdAt: new Date().toISOString(),
        lastUpdate: new Date().toISOString(),
      },
      version: '2.0.0',
      // extensionSettings will be managed by settingsStore
    }
  }

  // Migrate from legacy multi-key storage to consolidated single-key storage
  private migrateLegacyStorage(): ConsolidatedStorage {
    if (!this.isAvailable()) {
      return this.getDefaultStorage()
    }

    try {
      // Check if any legacy data exists
      const hasLegacyData = Object.values(LEGACY_STORAGE_KEYS).some(
        (key) => localStorage.getItem(key) !== null
      )

      if (!hasLegacyData) {
        return this.getDefaultStorage()
      }

      logger.debug('Migrating from legacy storage format...')

      const defaultStorage = this.getDefaultStorage()

      // Migrate each piece of data
      const bookmarksStr = localStorage.getItem(LEGACY_STORAGE_KEYS.BOOKMARKS)
      const metadataStr = localStorage.getItem(LEGACY_STORAGE_KEYS.METADATA)

      const consolidatedData: ConsolidatedStorage = {
        bookmarks: bookmarksStr
          ? JSON.parse(bookmarksStr)
          : defaultStorage.bookmarks,
        metadata: metadataStr
          ? JSON.parse(metadataStr)
          : defaultStorage.metadata,
        version: '2.0.0',
      }

      // Save to new consolidated format
      this.setStorage(consolidatedData)

      // Clean up legacy keys
      Object.values(LEGACY_STORAGE_KEYS).forEach((key) => {
        localStorage.removeItem(key)
      })

      logger.debug('Migration completed successfully')
      return consolidatedData
    } catch (error) {
      logger.error('Failed to migrate legacy storage:', error)
      return this.getDefaultStorage()
    }
  }

  // Helper methods to get/set individual sections (maintains compatibility with existing code)
  // Type-safe overloads for different storage keys
  private safeGet(
    key: typeof LEGACY_STORAGE_KEYS.BOOKMARKS,
    defaultValue: StoredBookmark[]
  ): StoredBookmark[]
  private safeGet(
    key: typeof LEGACY_STORAGE_KEYS.METADATA,
    defaultValue: AppMetadata
  ): AppMetadata
  private safeGet<T>(key: string, defaultValue: T): T {
    const storage = this.getStorage()

    switch (key) {
      case LEGACY_STORAGE_KEYS.BOOKMARKS:
        return (storage.bookmarks || []) as T
      case LEGACY_STORAGE_KEYS.METADATA:
        return (storage.metadata || defaultValue) as T
      default:
        return defaultValue
    }
  }

  private safeSet(
    key: typeof LEGACY_STORAGE_KEYS.BOOKMARKS,
    value: StoredBookmark[]
  ): boolean
  private safeSet(
    key: typeof LEGACY_STORAGE_KEYS.METADATA,
    value: AppMetadata
  ): boolean
  private safeSet<T>(key: string, value: T): boolean {
    const storage = this.getStorage()

    switch (key) {
      case LEGACY_STORAGE_KEYS.BOOKMARKS:
        storage.bookmarks = value as StoredBookmark[]
        break
      case LEGACY_STORAGE_KEYS.METADATA:
        storage.metadata = value as AppMetadata
        break
      default:
        return false
    }

    return this.setStorage(storage)
  }

  // Bookmark operations
  async getBookmarks(): Promise<StoredBookmark[]> {
    const bookmarks = this.safeGet(LEGACY_STORAGE_KEYS.BOOKMARKS, [])

    // Migration: Ensure all bookmarks have collections array and normalize boolean values
    let needsUpdate = false
    const migratedBookmarks = bookmarks.map((bookmark) => {
      let updated = { ...bookmark }

      // Ensure collections array exists
      if (!bookmark.collections) {
        needsUpdate = true
        updated = {
          ...updated,
          collections: ['uncategorized'],
          primaryCollection: 'uncategorized',
        }
      }

      // Normalize boolean values (in case they were imported as strings)
      const needsBooleanNormalization =
        typeof bookmark.is_starred === 'string' ||
        typeof bookmark.is_read === 'string' ||
        typeof bookmark.is_archived === 'string' ||
        typeof bookmark.is_deleted === 'string'

      if (needsBooleanNormalization) {
        needsUpdate = true
        updated = {
          ...updated,
          is_starred: this.normalizeBoolean(bookmark.is_starred),
          is_read: this.normalizeBoolean(bookmark.is_read),
          is_archived: this.normalizeBoolean(bookmark.is_archived),
          is_deleted: this.normalizeBoolean(bookmark.is_deleted),
        }
      }

      // Ensure is_deleted exists
      if (typeof bookmark.is_deleted === 'undefined') {
        needsUpdate = true
        updated = {
          ...updated,
          is_deleted: false,
        }
      }

      return updated
    })

    // Save migrated bookmarks if needed
    if (needsUpdate) {
      this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, migratedBookmarks)
    }

    return migratedBookmarks.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
  }

  async createBookmark(bookmark: BookmarkInsert): Promise<StoredBookmark> {
    const bookmarks = await this.getBookmarks()
    const newId =
      bookmarks.length > 0 ? Math.max(...bookmarks.map((b) => b.id)) + 1 : 1

    const newBookmark: StoredBookmark = {
      ...bookmark,
      id: bookmark.id || newId,
      collections: bookmark.collections || ['uncategorized'],
      primaryCollection: bookmark.primaryCollection || 'uncategorized',
      is_deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const updatedBookmarks = [newBookmark, ...bookmarks]

    if (this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, updatedBookmarks)) {
      await this.updateMetadata()
      return newBookmark
    }

    throw new Error('Failed to save bookmark to localStorage')
  }

  async updateBookmark(
    id: number,
    updates: Partial<StoredBookmark>
  ): Promise<StoredBookmark> {
    const bookmarks = await this.getBookmarks()
    const index = bookmarks.findIndex((b) => b.id === id)

    if (index === -1) {
      throw new Error(`Bookmark with id ${id} not found`)
    }

    const updatedBookmark: StoredBookmark = {
      ...bookmarks[index],
      ...updates,
      id, // Ensure ID doesn't change
      updated_at: new Date().toISOString(),
    }

    bookmarks[index] = updatedBookmark

    if (this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, bookmarks)) {
      await this.updateMetadata()
      return updatedBookmark
    }

    throw new Error('Failed to update bookmark in localStorage')
  }

  async deleteBookmark(id: number): Promise<void> {
    const bookmarks = await this.getBookmarks()
    const filteredBookmarks = bookmarks.filter((b) => b.id !== id)

    if (filteredBookmarks.length === bookmarks.length) {
      throw new Error(`Bookmark with id ${id} not found`)
    }

    if (this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, filteredBookmarks)) {
      await this.updateMetadata()
      return
    }

    throw new Error('Failed to delete bookmark from localStorage')
  }

  async toggleBookmarkStar(id: number): Promise<StoredBookmark> {
    const bookmarks = await this.getBookmarks()
    const bookmark = bookmarks.find((b) => b.id === id)

    if (!bookmark) {
      throw new Error(`Bookmark with id ${id} not found`)
    }

    return this.updateBookmark(id, { is_starred: !bookmark.is_starred })
  }

  async searchBookmarks(query: string): Promise<StoredBookmark[]> {
    const bookmarks = await this.getBookmarks()

    if (!query.trim()) {
      return bookmarks
    }

    const lowerQuery = query.toLowerCase()

    return bookmarks.filter(
      (bookmark) =>
        bookmark.title.toLowerCase().includes(lowerQuery) ||
        bookmark.content.toLowerCase().includes(lowerQuery) ||
        bookmark.author.toLowerCase().includes(lowerQuery) ||
        bookmark.domain.toLowerCase().includes(lowerQuery) ||
        bookmark.tags.some((tag) => tag.toLowerCase().includes(lowerQuery))
    )
  }

  async getBookmarksByTag(tag: string): Promise<StoredBookmark[]> {
    const bookmarks = await this.getBookmarks()
    return bookmarks.filter((bookmark) =>
      bookmark.tags.some((t) => t.toLowerCase() === tag.toLowerCase())
    )
  }

  async getStarredBookmarks(): Promise<StoredBookmark[]> {
    const bookmarks = await this.getBookmarks()
    return bookmarks.filter((bookmark) => bookmark.is_starred)
  }

  // Trash operations (soft delete)
  async moveToTrash(id: number): Promise<StoredBookmark> {
    return this.updateBookmark(id, {
      is_deleted: true,
      deleted_at: new Date().toISOString(),
    })
  }

  async restoreFromTrash(id: number): Promise<StoredBookmark> {
    return this.updateBookmark(id, {
      is_deleted: false,
      deleted_at: undefined,
    })
  }

  async getDeletedBookmarks(): Promise<StoredBookmark[]> {
    const bookmarks = await this.getBookmarks()
    return bookmarks
      .filter((bookmark) => bookmark.is_deleted)
      .sort((a, b) => {
        const aTime = a.deleted_at ? new Date(a.deleted_at).getTime() : 0
        const bTime = b.deleted_at ? new Date(b.deleted_at).getTime() : 0
        return bTime - aTime // Most recently deleted first
      })
  }

  async permanentlyDeleteBookmark(id: number): Promise<void> {
    const bookmarks = await this.getBookmarks()
    const filteredBookmarks = bookmarks.filter((b) => b.id !== id)

    if (filteredBookmarks.length === bookmarks.length) {
      throw new Error(`Bookmark with id ${id} not found`)
    }

    if (this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, filteredBookmarks)) {
      await this.updateMetadata()
      return
    }

    throw new Error('Failed to permanently delete bookmark from localStorage')
  }

  async emptyTrash(): Promise<void> {
    const bookmarks = await this.getBookmarks()
    const activeBookmarks = bookmarks.filter((b) => !b.is_deleted)

    if (this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, activeBookmarks)) {
      await this.updateMetadata()
      return
    }

    throw new Error('Failed to empty trash')
  }

  async cleanupOldTrash(daysOld: number = 30): Promise<number> {
    const bookmarks = await this.getBookmarks()
    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - daysOld)
    const cutoffTime = cutoffDate.getTime()

    let deletedCount = 0
    const filteredBookmarks = bookmarks.filter((bookmark) => {
      if (bookmark.is_deleted && bookmark.deleted_at) {
        const deletedTime = new Date(bookmark.deleted_at).getTime()
        if (deletedTime < cutoffTime) {
          deletedCount++
          return false // Remove old deleted bookmarks
        }
      }
      return true // Keep everything else
    })

    if (deletedCount > 0) {
      if (this.safeSet(LEGACY_STORAGE_KEYS.BOOKMARKS, filteredBookmarks)) {
        await this.updateMetadata()
      }
    }

    return deletedCount
  }

  // Metadata operations
  private async updateMetadata(): Promise<void> {
    const bookmarks = await this.getBookmarks()
    const currentMetadata = this.safeGet(LEGACY_STORAGE_KEYS.METADATA, {
      version: '1.0.0',
      totalBookmarks: 0,
      createdAt: new Date().toISOString(),
      lastUpdate: new Date().toISOString(),
    })

    const updatedMetadata: AppMetadata = {
      version: currentMetadata.version || '1.0.0',
      totalBookmarks: bookmarks.length,
      createdAt: currentMetadata.createdAt || new Date().toISOString(),
      lastUpdate: new Date().toISOString(),
      lastBackup: currentMetadata.lastBackup,
      storageUsed: currentMetadata.storageUsed,
      maxStorage: currentMetadata.maxStorage,
    }

    this.safeSet(LEGACY_STORAGE_KEYS.METADATA, updatedMetadata)
  }

  async getMetadata(): Promise<AppMetadata> {
    return this.safeGet(LEGACY_STORAGE_KEYS.METADATA, {
      version: '1.0.0',
      totalBookmarks: 0,
      createdAt: new Date().toISOString(),
      lastUpdate: new Date().toISOString(),
    })
  }

  // Data export/import operations
  async exportData(): Promise<{
    bookmarks: StoredBookmark[]
    metadata: AppMetadata
    exportedAt: string
    version: string
    views?: unknown[]
    tagCategories?: {
      categories: unknown[]
      tagCategoryMappings: Record<string, string>
    }
    settings?: Record<string, unknown>
  }> {
    const [bookmarks, metadata] = await Promise.all([
      this.getBookmarks(),
      this.getMetadata(),
    ])

    const consolidated = this.getStorage()
    const views = this.readJsonArray('bookmarkhub_views')
    const tagCategories = this.readTagCategories()
    const settings = this.readSettings(consolidated.extensionSettings)

    return {
      bookmarks,
      metadata,
      exportedAt: new Date().toISOString(),
      version: '3.0.0',
      views,
      tagCategories,
      settings,
    }
  }

  async importData(data: {
    bookmarks?: StoredBookmark[]
    metadata?: AppMetadata
    version?: string
    views?: unknown[]
    tagCategories?: {
      categories: unknown[]
      tagCategoryMappings: Record<string, string>
    }
    settings?: Record<string, unknown>
  }): Promise<void> {
    const viewsKey = 'bookmarkhub_views'
    const tagCategoriesKey = 'tag-categories-storage'
    const transactionKeys = [
      STORAGE_KEY,
      ...Object.values(LEGACY_STORAGE_KEYS),
      viewsKey,
      tagCategoriesKey,
    ]
    let before: Map<string, string | null> | undefined

    try {
      // Capture every key that import or lazy migration may modify so a failed
      // multi-key restore can return storage to its exact prior state.
      before = new Map(
        transactionKeys.map((key) => [key, localStorage.getItem(key)])
      )
      const storage = this.getStorage()

      if (data.bookmarks) {
        storage.bookmarks = data.bookmarks.map((bookmark) => ({
          ...bookmark,
          collections: bookmark.collections || ['uncategorized'],
          primaryCollection: bookmark.primaryCollection || 'uncategorized',
        }))
      }

      if (data.metadata) {
        storage.metadata = { ...storage.metadata, ...data.metadata }
      }

      storage.metadata = {
        ...storage.metadata,
        totalBookmarks: storage.bookmarks.length,
        lastUpdate: new Date().toISOString(),
      }

      if (data.settings) {
        const currentValue = storage.extensionSettings
        const currentObject =
          currentValue && typeof currentValue === 'object'
            ? (currentValue as Record<string, unknown>)
            : {}
        const wrappedState =
          currentObject.state && typeof currentObject.state === 'object'
            ? (currentObject.state as Record<string, unknown>)
            : currentObject
        const nextState = { ...wrappedState }

        for (const section of ['extension', 'display', 'privacy'] as const) {
          const importedSection = data.settings[section]
          if (
            importedSection &&
            typeof importedSection === 'object' &&
            !Array.isArray(importedSection)
          ) {
            const existingSection = nextState[section]
            nextState[section] = {
              ...(existingSection && typeof existingSection === 'object'
                ? (existingSection as Record<string, unknown>)
                : {}),
              ...(importedSection as Record<string, unknown>),
            }
          }
        }

        storage.extensionSettings = currentObject.state
          ? { ...currentObject, state: nextState }
          : nextState
      }

      if (!this.setStorage(storage)) {
        throw new Error('Failed to save bookmarks, metadata, or settings')
      }

      if (data.views) {
        localStorage.setItem(viewsKey, JSON.stringify(data.views))
      }

      if (data.tagCategories) {
        localStorage.setItem(
          tagCategoriesKey,
          JSON.stringify({ state: data.tagCategories, version: 1 })
        )
      }
    } catch (error) {
      const rollbackFailures: string[] = []
      if (before) {
        for (const key of [...transactionKeys].reverse()) {
          const previousValue = before.get(key) ?? null
          try {
            const currentValue = localStorage.getItem(key)
            // Avoid unnecessary writes when the failed operation did not
            // change this key, especially when storage is full.
            if (currentValue === previousValue) continue
            if (previousValue === null) {
              localStorage.removeItem(key)
            } else {
              localStorage.setItem(key, previousValue)
            }
          } catch {
            rollbackFailures.push(key)
          }
        }

        for (const key of transactionKeys) {
          try {
            if (localStorage.getItem(key) !== before.get(key)) {
              rollbackFailures.push(key)
            }
          } catch {
            rollbackFailures.push(key)
          }
        }
      } else {
        rollbackFailures.push(...transactionKeys)
      }

      throw new Error(
        `Failed to import data: ${error instanceof Error ? error.message : 'Unknown error'}. ${
          rollbackFailures.length === 0
            ? 'The previous data was restored.'
            : `Partial restore may remain; rollback could not be verified for: ${rollbackFailures.join(', ')}.`
        }`
      )
    }
  }

  private readJsonArray(key: string): unknown[] | undefined {
    try {
      const value = localStorage.getItem(key)
      if (!value) return undefined
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : undefined
    } catch (error) {
      logger.warn(`Failed to read backup data from ${key}`, error)
      return undefined
    }
  }

  private readTagCategories():
    | { categories: unknown[]; tagCategoryMappings: Record<string, string> }
    | undefined {
    try {
      const value = localStorage.getItem('tag-categories-storage')
      if (!value) return undefined
      const parsed = JSON.parse(value)
      const state = parsed?.state || parsed
      if (
        Array.isArray(state?.categories) &&
        state.tagCategoryMappings &&
        typeof state.tagCategoryMappings === 'object' &&
        !Array.isArray(state.tagCategoryMappings)
      ) {
        return {
          categories: state.categories,
          tagCategoryMappings: state.tagCategoryMappings,
        }
      }
    } catch (error) {
      logger.warn('Failed to read tag categories for backup', error)
    }
    return undefined
  }

  private readSettings(value: unknown): {
    extension?: Record<string, unknown>
    display?: Record<string, unknown>
    privacy?: Record<string, unknown>
  } {
    if (!value || typeof value !== 'object') return {}
    const stored = value as { state?: Record<string, unknown> }
    const state = stored.state || (value as Record<string, unknown>)
    return {
      ...(state.extension
        ? { extension: state.extension as Record<string, unknown> }
        : {}),
      ...(state.display
        ? { display: state.display as Record<string, unknown> }
        : {}),
      ...(state.privacy
        ? { privacy: state.privacy as Record<string, unknown> }
        : {}),
    }
  }

  async clearAllData(): Promise<void> {
    if (!this.isAvailable()) {
      throw new Error('localStorage is not available')
    }

    try {
      // Remove consolidated storage
      localStorage.removeItem(STORAGE_KEY)

      // Also remove legacy keys if they exist
      localStorage.removeItem(LEGACY_STORAGE_KEYS.BOOKMARKS)
      localStorage.removeItem(LEGACY_STORAGE_KEYS.COLLECTIONS)
      localStorage.removeItem(LEGACY_STORAGE_KEYS.BOOKMARK_COLLECTIONS)
      localStorage.removeItem(LEGACY_STORAGE_KEYS.SETTINGS)
      localStorage.removeItem(LEGACY_STORAGE_KEYS.METADATA)
    } catch (error) {
      throw new Error(
        `Failed to clear data: ${error instanceof Error ? error.message : 'Unknown error'}`
      )
    }
  }

  // Utility methods
  // App state management
  getHasBeenCleared(): boolean {
    try {
      const data = this.getStorage()
      return data.appState?.hasBeenCleared ?? false
    } catch {
      return false
    }
  }

  setHasBeenCleared(value: boolean): void {
    try {
      const data = this.getStorage()
      data.appState = {
        ...data.appState,
        hasBeenCleared: value,
      }
      this.setStorage(data)
    } catch (error) {
      logger.error('Failed to set hasBeenCleared flag:', error)
    }
  }

  getLastImportSource(): 'file' | 'extension' | null {
    try {
      const data = this.getStorage()
      return data.appState?.lastImportSource ?? null
    } catch {
      return null
    }
  }

  setLastImportSource(source: 'file' | 'extension' | null): void {
    try {
      const data = this.getStorage()
      data.appState = {
        ...data.appState,
        lastImportSource: source,
        lastImportTimestamp: source ? new Date().toISOString() : undefined,
      }
      this.setStorage(data)
    } catch (error) {
      logger.error('Failed to set lastImportSource flag:', error)
    }
  }

  async getStorageInfo(): Promise<{
    isAvailable: boolean
    usedSpace: number
    totalBookmarks: number
    lastUpdate: string
  }> {
    const isAvailable = this.isAvailable()
    let usedSpace = 0

    if (isAvailable) {
      // Estimate used space (rough calculation)
      try {
        const consolidatedData = localStorage.getItem(STORAGE_KEY)
        usedSpace = consolidatedData ? consolidatedData.length : 0
      } catch {
        usedSpace = 0
      }
    }

    const metadata = await this.getMetadata()

    return {
      isAvailable,
      usedSpace,
      totalBookmarks: metadata.totalBookmarks,
      lastUpdate: metadata.lastUpdate,
    }
  }
}

// Export singleton instance
export const localStorageService = new LocalStorageService()

// Export for testing
export { LocalStorageService }
