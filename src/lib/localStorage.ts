import {
  withLibraryLock,
  isLibrary,
  createLibrary,
  readLibrary,
  discardLibrary,
  addRecord,
  editRecord,
  clearDatabase,
  supportsDatabase,
  keepCopy,
  listCopies,
  readCopy,
} from './libraryDatabase'
import { readSnapshot, removeSnapshot } from './bookmarkSnapshots'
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
const CORRUPTED_STORAGE_ERROR = 'BookmarkHub storage is corrupted'

// Legacy keys for migration
const LEGACY_STORAGE_KEYS = {
  BOOKMARKS: 'x-bookmark-manager-bookmarks',
  COLLECTIONS: 'x-bookmark-manager-collections',
  BOOKMARK_COLLECTIONS: 'x-bookmark-manager-bookmark-collections',
  SETTINGS: 'x-bookmark-manager-settings',
  METADATA: 'x-bookmark-manager-metadata',
} as const

class StorageMigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageMigrationError'
  }
}

// Consolidated storage structure
interface ConsolidatedStorage {
  snapshot?: string
  lastExtensionBatch?: string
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
  private isAvailable(propagateQuota = false): boolean {
    try {
      const test = '__localStorage_test__'
      localStorage.setItem(test, test)
      localStorage.removeItem(test)
      return true
    } catch (error) {
      if (
        propagateQuota &&
        error instanceof Error &&
        error.name === 'QuotaExceededError'
      )
        throw error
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

  private parseStorage(item: string): ConsolidatedStorage {
    let parsed: unknown
    try {
      parsed = JSON.parse(item)
    } catch {
      throw new Error(CORRUPTED_STORAGE_ERROR)
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      !Array.isArray((parsed as Partial<ConsolidatedStorage>).bookmarks)
    ) {
      throw new Error(CORRUPTED_STORAGE_ERROR)
    }

    return parsed as ConsolidatedStorage
  }

  // Get the entire consolidated storage
  private getStorage(): ConsolidatedStorage {
    try {
      const item = localStorage.getItem(STORAGE_KEY)
      if (item === null) {
        // Check if legacy data exists and migrate it
        const storage = this.migrateLegacyStorage()
        // Fresh installs have no legacy data, so persist the empty structure.
        // A failed migration throws before reaching this point, leaving the
        // legacy data as the only source of truth.
        if (!localStorage.getItem(STORAGE_KEY)) {
          this.setStorage(storage)
        }
        return storage
      }
      return this.parseStorage(item)
    } catch (error) {
      if (error instanceof StorageMigrationError) {
        throw error
      }
      if (error instanceof Error && error.message === CORRUPTED_STORAGE_ERROR) {
        throw error
      }
      logger.error('Failed to read localStorage:', error)
      throw error
    }
  }

  // Set the entire consolidated storage
  private setStorage(
    data: ConsolidatedStorage,
    propagateQuota = false
  ): boolean {
    if (!this.isAvailable(propagateQuota)) {
      logger.warn('localStorage is not available, cannot save data')
      return false
    }

    try {
      const current = localStorage.getItem(STORAGE_KEY)
      if (current !== null) {
        // Never replace data the app cannot read. The Chrome extension shares
        // this key and also expects the consolidated JSON shape.
        this.parseStorage(current)
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
      return true
    } catch (error) {
      if (
        propagateQuota &&
        error instanceof Error &&
        error.name === 'QuotaExceededError'
      )
        throw error
      logger.error('Failed to save to localStorage:', error)
      return false
    }
  }

  getCorruptedStorage(): string | null {
    try {
      const item = localStorage.getItem(STORAGE_KEY)
      if (item === null) return null
      this.parseStorage(item)
      return null
    } catch (error) {
      if (error instanceof Error && error.message === CORRUPTED_STORAGE_ERROR) {
        try {
          return localStorage.getItem(STORAGE_KEY)
        } catch {
          return null
        }
      }
      return null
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

      // Do not remove the only copy of user data unless the new key was
      // written and can be read back intact. This matters when localStorage is
      // full or the browser blocks writes.
      const serializedData = JSON.stringify(consolidatedData)
      if (!this.setStorage(consolidatedData)) {
        throw new Error('Failed to persist consolidated storage')
      }

      const persistedData = localStorage.getItem(STORAGE_KEY)
      if (persistedData !== serializedData) {
        // The legacy source remains intact. Remove a partial or stale
        // destination if possible so the next read can retry the migration.
        try {
          if (persistedData !== null) {
            localStorage.removeItem(STORAGE_KEY)
          }
        } catch (error) {
          logger.warn('Failed to clear unverified consolidated storage:', error)
        }
        throw new StorageMigrationError(
          'Consolidated storage did not match migrated data'
        )
      }

      JSON.parse(persistedData)

      // Clean up legacy keys
      Object.values(LEGACY_STORAGE_KEYS).forEach((key) => {
        try {
          localStorage.removeItem(key)
        } catch (error) {
          // The consolidated copy is already durable. A failed cleanup may
          // leave a stale legacy key, but must not hide the migrated data.
          logger.warn(`Failed to remove legacy storage key ${key}:`, error)
        }
      })

      logger.debug('Migration completed successfully')
      return consolidatedData
    } catch (error) {
      logger.error('Failed to migrate legacy storage:', error)
      // Propagate the failure so reads and writes cannot persist an empty
      // default over the legacy data. A later call can retry the migration.
      if (error instanceof StorageMigrationError) throw error
      throw new StorageMigrationError('Failed to migrate legacy storage', {
        cause: error,
      })
    }
  }

  private async commitLibrary(
    storage: ConsolidatedStorage,
    propagateQuota = false
  ): Promise<boolean> {
    const previous = storage.snapshot
    if (!supportsDatabase()) return this.setStorage(storage, propagateQuota)
    storage.metadata = {
      ...this.getDefaultStorage().metadata,
      ...storage.metadata,
      totalBookmarks: storage.bookmarks.length,
      lastUpdate: new Date().toISOString(),
    }
    const baseline = localStorage.getItem(STORAGE_KEY)
    const next = await createLibrary(storage.bookmarks)
    // Keep the old pointer until the new snapshot can be read back.
    try {
      if ((await readLibrary(next)).length !== storage.bookmarks.length)
        throw new Error('Incomplete library snapshot')
    } catch (error) {
      await discardLibrary(next)
      throw error
    }
    // A settings write can land while the browser is copying a large library.
    // Preserve it, but never commit over a newer library or an explicit clear.
    const latest = localStorage.getItem(STORAGE_KEY)
    if (baseline !== latest) {
      try {
        const before = this.parseStorage(baseline ?? '')
        const current = this.parseStorage(latest ?? '')
        if (
          before.snapshot !== current.snapshot ||
          JSON.stringify(before.bookmarks) !==
            JSON.stringify(current.bookmarks) ||
          JSON.stringify(before.appState) !==
            JSON.stringify(current.appState) ||
          before.metadata?.lastUpdate !== current.metadata?.lastUpdate
        )
          throw new Error('Conflicting write')
        storage.uiPreferences = current.uiPreferences
        storage.consent = current.consent
        if (
          JSON.stringify(current.extensionSettings) !==
          JSON.stringify(before.extensionSettings)
        )
          storage.extensionSettings = current.extensionSettings
      } catch {
        await discardLibrary(next)
        return false
      }
    }
    try {
      if (
        !this.setStorage(
          { ...storage, bookmarks: [], snapshot: next },
          propagateQuota
        )
      ) {
        await discardLibrary(next)
        return false
      }
    } catch (error) {
      await discardLibrary(next)
      throw error
    }
    void (
      previous && isLibrary(previous)
        ? discardLibrary(previous)
        : removeSnapshot(previous)
    ).catch((error) => logger.warn('Snapshot cleanup failed', error))
    return true
  }

  private saveLibrary(bookmarks: StoredBookmark[]) {
    return this.commitLibrary({ ...this.getStorage(), bookmarks })
  }

  async mergeBatch<T>(
    batch: string,
    merge: (rows: StoredBookmark[]) => { rows: StoredBookmark[]; result: T }
  ) {
    return withLibraryLock(async () => {
      const current = await this.readRows()
      if (this.getStorage().lastExtensionBatch === batch) return null
      const { rows, result } = merge(current)
      if (current.length && supportsDatabase())
        await keepCopy(this.makeExport(current, this.getStorage()))
      await this.saveExtensionBatch(batch, rows)
      if (
        (await this.readRows()).length !== rows.length ||
        this.getStorage().lastExtensionBatch !== batch
      )
        throw new Error('Could not verify the saved library.')
      return result
    })
  }

  private async saveExtensionBatch(batch: string, bookmarks: StoredBookmark[]) {
    const storage = this.getStorage()
    storage.bookmarks = bookmarks
    storage.lastExtensionBatch = batch
    storage.appState = {
      ...storage.appState,
      hasBeenCleared: false,
      lastImportSource: 'extension',
      lastImportTimestamp: new Date().toISOString(),
    }
    storage.metadata = {
      ...this.getDefaultStorage().metadata,
      ...storage.metadata,
      totalBookmarks: bookmarks.length,
      lastUpdate: new Date().toISOString(),
    }
    if (!(await this.commitLibrary(storage, true)))
      throw new Error('Cannot save library. Check available space and retry.')
  }

  // Bookmark operations
  getBookmarks() {
    return withLibraryLock(() => this.readRows())
  }

  private async readRows(): Promise<StoredBookmark[]> {
    const storage = this.getStorage()
    const bookmarks = storage.snapshot
      ? [
          ...(await (isLibrary(storage.snapshot)
            ? readLibrary(storage.snapshot)
            : readSnapshot(storage.snapshot))),
          ...storage.bookmarks,
        ]
      : storage.bookmarks
    if (storage.snapshot && this.getStorage().snapshot !== storage.snapshot)
      throw new Error('Library changed in another tab. Please retry.')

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
    const migrating =
      supportsDatabase() &&
      bookmarks.length &&
      (!isLibrary(storage.snapshot) || storage.bookmarks.length > 0)
    if (migrating) {
      // Leave the source intact if backup or migration fails.
      try {
        await keepCopy(this.makeExport(migratedBookmarks, storage))
        if (
          !(await this.commitLibrary({
            ...storage,
            bookmarks: migratedBookmarks,
          }))
        )
          throw new Error('Library changed. Retry migration.')
      } catch (error) {
        logger.warn('Migration deferred. Original library preserved.', error)
      }
    } else if (needsUpdate) await this.saveLibrary(migratedBookmarks)

    return migratedBookmarks.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
  }

  private notifyEdit(delta: number) {
    // IndexedDB is authoritative. A full localStorage must not turn a committed edit into a failed operation.
    const current = this.getStorage()
    current.metadata = {
      ...current.metadata,
      lastUpdate: new Date().toISOString(),
      totalBookmarks: Math.max(0, current.metadata.totalBookmarks + delta),
    }
    this.setStorage(current)
  }

  hasRecordLibrary() {
    return isLibrary(this.getStorage().snapshot)
  }

  private activeLibrary() {
    if (!supportsDatabase()) return
    const storage = this.getStorage()
    if (isLibrary(storage.snapshot) && !storage.bookmarks.length)
      return storage.snapshot
  }

  appendBatch(items: BookmarkInsert[], removeDemo: boolean) {
    return withLibraryLock(async () => {
      const previous = await this.readRows()
      const existing = removeDemo
        ? previous.filter((row) => row.user_id !== 'demo-user')
        : previous
      const storage = this.getStorage()
      if (previous.length && supportsDatabase())
        await keepCopy(this.makeExport(previous, storage))
      let id = existing.reduce(
        (max, row) => Math.max(max, Math.ceil(row.id)),
        0
      )
      const now = new Date().toISOString()
      const added = items.map((item) => ({
        ...item,
        id: ++id,
        created_at: now,
        updated_at: now,
        is_deleted: false,
        collections: item.collections || ['uncategorized'],
        primaryCollection: item.primaryCollection || 'uncategorized',
      }))
      storage.bookmarks = [...added, ...existing]
      storage.metadata = {
        ...storage.metadata,
        totalBookmarks: storage.bookmarks.length,
        lastUpdate: now,
      }
      if (!(await this.commitLibrary(storage)))
        throw new Error('Could not save import. Existing bookmarks were kept.')
      return storage.bookmarks
    })
  }

  async createBookmark(bookmark: BookmarkInsert): Promise<StoredBookmark> {
    return withLibraryLock(async () => {
      const key = this.activeLibrary()
      if (key) {
        const now = new Date().toISOString()
        const saved = await addRecord(key, {
          ...bookmark,
          id: bookmark.id || 0,
          collections: bookmark.collections || ['uncategorized'],
          primaryCollection: bookmark.primaryCollection || 'uncategorized',
          is_deleted: false,
          created_at: now,
          updated_at: now,
        })
        this.notifyEdit(1)
        return saved
      }
      const bookmarks = await this.readRows()
      const newId =
        bookmarks.length > 0 ? Math.max(...bookmarks.map((b) => b.id)) + 1 : 1

      const now = new Date().toISOString()
      const newBookmark: StoredBookmark = {
        ...bookmark,
        id: bookmark.id || newId,
        collections: bookmark.collections || ['uncategorized'],
        primaryCollection: bookmark.primaryCollection || 'uncategorized',
        is_deleted: false,
        created_at: now,
        updated_at: now,
      }

      const updatedBookmarks = [newBookmark, ...bookmarks]
      const storage = this.getStorage()
      const metadata = storage.metadata
      storage.bookmarks = updatedBookmarks
      storage.metadata = {
        ...this.getDefaultStorage().metadata,
        ...metadata,
        totalBookmarks: updatedBookmarks.length,
        lastUpdate: now,
      }

      if (await this.commitLibrary(storage)) {
        return newBookmark
      }

      throw new Error('Failed to save bookmark to localStorage')
    })
  }

  async updateBookmark(id: number, updates: Partial<StoredBookmark>) {
    return withLibraryLock(() => this.updateUnlocked(id, updates))
  }
  private async updateUnlocked(
    id: number,
    updates: Partial<StoredBookmark>
  ): Promise<StoredBookmark> {
    const key = this.activeLibrary()
    if (key) {
      const saved = await editRecord(key, id, updates)
      this.notifyEdit(0)
      return saved
    }
    const bookmarks = await this.readRows()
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

    if (await this.saveLibrary(bookmarks)) {
      await this.updateMetadata()
      return updatedBookmark
    }

    throw new Error('Failed to update bookmark in localStorage')
  }

  async deleteBookmark(id: number): Promise<void> {
    return withLibraryLock(async () => {
      const key = this.activeLibrary()
      if (key) {
        await editRecord(key, id, 'delete')
        this.notifyEdit(-1)
        return
      }
      const bookmarks = await this.readRows()
      const filteredBookmarks = bookmarks.filter((b) => b.id !== id)

      if (filteredBookmarks.length === bookmarks.length) {
        throw new Error(`Bookmark with id ${id} not found`)
      }

      if (await this.saveLibrary(filteredBookmarks)) {
        await this.updateMetadata()
        return
      }

      throw new Error('Failed to delete bookmark from localStorage')
    })
  }

  async toggleBookmarkStar(id: number): Promise<StoredBookmark> {
    return withLibraryLock(async () => {
      const key = this.activeLibrary()
      if (key) {
        const saved = await editRecord(key, id, 'toggle')
        this.notifyEdit(0)
        return saved
      }
      const bookmarks = await this.readRows()
      const bookmark = bookmarks.find((b) => b.id === id)

      if (!bookmark) {
        throw new Error(`Bookmark with id ${id} not found`)
      }

      return this.updateUnlocked(id, { is_starred: !bookmark.is_starred })
    })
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
    return withLibraryLock(async () => {
      const key = this.activeLibrary()
      if (key) {
        await editRecord(key, id, 'delete')
        this.notifyEdit(-1)
        return
      }
      const bookmarks = await this.readRows()
      const filteredBookmarks = bookmarks.filter((b) => b.id !== id)

      if (filteredBookmarks.length === bookmarks.length) {
        throw new Error(`Bookmark with id ${id} not found`)
      }

      if (await this.saveLibrary(filteredBookmarks)) {
        await this.updateMetadata()
        return
      }

      throw new Error('Failed to permanently delete bookmark from localStorage')
    })
  }

  async emptyTrash(): Promise<void> {
    return withLibraryLock(async () => {
      const bookmarks = await this.readRows()
      const activeBookmarks = bookmarks.filter((b) => !b.is_deleted)

      if (await this.saveLibrary(activeBookmarks)) {
        await this.updateMetadata()
        return
      }

      throw new Error('Failed to empty trash')
    })
  }

  async cleanupOldTrash(daysOld: number = 30): Promise<number> {
    return withLibraryLock(async () => {
      const bookmarks = await this.readRows()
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
        if (await this.saveLibrary(filteredBookmarks)) {
          await this.updateMetadata()
        }
      }

      return deletedCount
    })
  }

  // Metadata operations
  private async updateMetadata(): Promise<void> {
    const bookmarks = await this.readRows()
    const storage = this.getStorage()
    const currentMetadata =
      storage.metadata ?? this.getDefaultStorage().metadata
    const updatedMetadata: AppMetadata = {
      version: currentMetadata.version || '1.0.0',
      totalBookmarks: bookmarks.length,
      createdAt: currentMetadata.createdAt || new Date().toISOString(),
      lastUpdate: new Date().toISOString(),
      lastBackup: currentMetadata.lastBackup,
      storageUsed: currentMetadata.storageUsed,
      maxStorage: currentMetadata.maxStorage,
    }

    if (!this.setStorage({ ...storage, metadata: updatedMetadata })) {
      throw new Error('Failed to save bookmark metadata to localStorage')
    }
  }

  async getMetadata(): Promise<AppMetadata> {
    return this.getStorage().metadata ?? this.getDefaultStorage().metadata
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
    return withLibraryLock(async () =>
      this.makeExport(await this.readRows(), this.getStorage())
    )
  }

  private makeExport(
    bookmarks: StoredBookmark[],
    consolidated: ConsolidatedStorage
  ) {
    const metadata = {
      ...this.getDefaultStorage().metadata,
      ...consolidated.metadata,
      totalBookmarks: bookmarks.length,
    }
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

  async backup(daily = false) {
    return withLibraryLock(async () => {
      const latest = (await listCopies())[0]
      if (daily && latest && Date.now() - latest < 86400000) return latest
      const rows = await this.readRows()
      if (!rows.length) return null
      if (daily && (await listCopies())[0] !== latest)
        return (await listCopies())[0]
      return keepCopy(this.makeExport(rows, this.getStorage()))
    })
  }

  async restoreCopy(timestamp: number) {
    const data = await readCopy(timestamp)
    return withLibraryLock(async () => {
      const raw = this.getCorruptedStorage()
      if (raw !== null) localStorage.removeItem(STORAGE_KEY)
      try {
        await this.restoreData(data, true)
      } catch (error) {
        if (raw !== null) localStorage.setItem(STORAGE_KEY, raw)
        throw error
      }
    })
  }

  async importData(data: Parameters<LocalStorageService['restoreData']>[0]) {
    return withLibraryLock(() => this.restoreData(data))
  }

  private async restoreData(
    data: {
      bookmarks?: StoredBookmark[]
      metadata?: AppMetadata
      version?: string
      views?: unknown[]
      tagCategories?: {
        categories: unknown[]
        tagCategoryMappings: Record<string, string>
      }
      settings?: Record<string, unknown>
    },
    recovering = false
  ): Promise<void> {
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
        if (
          supportsDatabase() &&
          (storage.snapshot || storage.bookmarks.length)
        ) {
          try {
            const previous = storage.snapshot
              ? [
                  ...(await (isLibrary(storage.snapshot)
                    ? readLibrary(storage.snapshot)
                    : readSnapshot(storage.snapshot))),
                  ...storage.bookmarks,
                ]
              : storage.bookmarks
            if (previous.length)
              await keepCopy(this.makeExport(previous, storage))
          } catch (error) {
            if (!recovering) throw error
          }
        }
        delete storage.lastExtensionBatch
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
        ...this.getDefaultStorage().metadata,
        ...storage.metadata,
        totalBookmarks: data.bookmarks
          ? storage.bookmarks.length
          : storage.metadata.totalBookmarks,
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

      if (data.views) {
        localStorage.setItem(viewsKey, JSON.stringify(data.views))
      }

      if (data.tagCategories) {
        localStorage.setItem(
          tagCategoriesKey,
          JSON.stringify({ state: data.tagCategories, version: 1 })
        )
      }
      if (
        data.bookmarks
          ? !(await this.commitLibrary(storage))
          : !this.setStorage(storage)
      ) {
        throw new Error('Failed to save bookmarks, metadata, or settings')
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
    return withLibraryLock(async () => {
      if (!this.isAvailable()) {
        throw new Error('localStorage is not available')
      }

      try {
        const snapshot =
          this.getCorruptedStorage() === null
            ? this.getStorage().snapshot
            : undefined
        if (supportsDatabase()) await clearDatabase()
        localStorage.removeItem('bookmarkhub-import-history')
        // Remove consolidated storage
        localStorage.removeItem(STORAGE_KEY)
        if (!isLibrary(snapshot)) await removeSnapshot(snapshot)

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
    })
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
