/**
 * Data validation and migration utilities for localStorage using Zod
 */

import { z } from 'zod'
import type {
  Bookmark,
  BookmarkInsert,
  ExportData,
  AppMetadata,
} from '@/types/bookmark'
import { DataProcessingService } from '@/services/dataProcessingService'

// Zod schemas
export const urlSchema = z.string().url()

// Platform-specific metadata schemas
export const xTwitterMetadataSchema = z.object({
  platform: z.literal('x.com'),
  tweet_date: z.string(),
  extracted_at: z.string(),
  username: z.string(),
  display_name: z.string(),
  has_video: z.boolean(),
  images: z.array(z.string()).optional(),
  profile_image_normal: z.string().optional(),
  profile_image_bigger: z.string().optional(),
})

export const genericWebMetadataSchema = z
  .object({
    platform: z.union([z.literal('web'), z.literal('other')]),
  })
  .catchall(z.unknown())

export const bookmarkMetadataSchema = z.union([
  xTwitterMetadataSchema,
  genericWebMetadataSchema,
])

export const bookmarkSchema = z.object({
  id: z.number(),
  user_id: z.string(),
  title: z.string().min(1),
  url: urlSchema,
  description: z.string(),
  content: z.string(),
  thumbnail_url: z.string().optional(),
  favicon_url: z.string().optional(),
  author: z.string(),
  domain: z.string(),
  source_platform: z.string(),
  source_id: z.string().optional(),
  engagement_score: z.number(),
  is_starred: z.boolean(),
  is_read: z.boolean(),
  is_archived: z.boolean(),
  is_shared: z.boolean().default(false),
  shared_at: z.string().optional(),
  is_deleted: z.boolean().default(false),
  deleted_at: z.string().optional(),
  tags: z.array(z.string()),
  collections: z.array(z.string()).default(['uncategorized']),
  metadata: bookmarkMetadataSchema.optional(),
  created_at: z.string(),
  updated_at: z.string(),
})

export const bookmarkInsertSchema = bookmarkSchema.omit({
  id: true,
  created_at: true,
  updated_at: true,
})

export const appSettingsSchema = z.object({
  theme: z.enum(['dark', 'light']),
  viewMode: z.enum(['grid', 'list']),
  defaultSort: z.enum(['newest', 'oldest', 'title', 'domain']),
  showMetrics: z.boolean(),
  compactMode: z.boolean(),
  autoBackup: z.boolean(),
  exportFormat: z.enum(['json', 'csv', 'html']),
  maxBookmarks: z.number().optional(),
  autoTagging: z.boolean().optional(),
})

export const appMetadataSchema = z.object({
  version: z.string(),
  lastBackup: z.string().optional(),
  totalBookmarks: z.number(),
  createdAt: z.string(),
  lastUpdate: z.string(),
  storageUsed: z.number().optional(),
  maxStorage: z.number().optional(),
  importSource: z.string().optional(),
})

export const exportDataSchema = z.object({
  bookmarks: z.array(bookmarkSchema),
  settings: appSettingsSchema,
  metadata: appMetadataSchema,
  exportedAt: z.string(),
  version: z.string(),
})

// Validation functions
export const isValidUrl = (url: string): boolean => {
  return urlSchema.safeParse(url).success
}

export const isValidBookmark = (bookmark: unknown): bookmark is Bookmark => {
  return bookmarkSchema.safeParse(bookmark).success
}

export const isValidBookmarkInsert = (
  bookmark: unknown
): bookmark is BookmarkInsert => {
  return bookmarkInsertSchema.safeParse(bookmark).success
}

export const isValidMetadata = (metadata: unknown): metadata is AppMetadata => {
  return appMetadataSchema.safeParse(metadata).success
}

// Sanitization functions
export const sanitizeBookmark = (bookmark: unknown): BookmarkInsert | null => {
  const sanitized = DataProcessingService.sanitizeBookmark(bookmark)
  if (!sanitized) return null

  // Use Zod to validate the final structure
  const result = bookmarkInsertSchema.safeParse(sanitized)
  return result.success ? result.data : null
}

export const extractDomain = (url: string): string => {
  return DataProcessingService.extractDomain(url)
}

// Migration functions for backward compatibility
export const migrateBookmarkData = (data: unknown[]): Bookmark[] => {
  const migrated: Bookmark[] = []

  for (const rawItem of data) {
    if (!rawItem || typeof rawItem !== 'object') continue
    const item = rawItem as Record<string, unknown>
    // Handle old format (mock data) vs new format (localStorage)
    const authorRaw = item.author
    const authorStr =
      typeof authorRaw === 'string'
        ? authorRaw
        : authorRaw && typeof authorRaw === 'object' && 'name' in authorRaw
          ? String((authorRaw as Record<string, unknown>).name)
          : 'Unknown Author'

    const sanitized = sanitizeBookmark({
      user_id: item.user_id || 'ae879c80-f3fc-4e05-a837-384e4b9bfb28',
      title: item.title,
      url: item.url,
      description: item.description || item.content || '',
      content: item.content || item.description || '',
      author: authorStr,
      domain: item.domain || extractDomain(String(item.url || '')),
      source_platform: item.source_platform || 'manual',
      engagement_score: item.engagement_score || 0,
      is_starred: item.is_starred || item.isStarred || false,
      is_read: item.is_read || false,
      is_archived: item.is_archived || false,
      is_shared: item.is_shared || false,
      shared_at: item.shared_at,
      is_deleted: item.is_deleted || false,
      deleted_at: item.deleted_at,
      tags: item.tags || [],
      thumbnail_url: item.thumbnail_url,
      favicon_url: item.favicon_url,
      source_id: item.source_id,
      metadata: item.metadata,
    })

    if (sanitized) {
      migrated.push({
        ...sanitized,
        id: Number(item.id) || migrated.length + 1,
        created_at: String(
          item.created_at || item.timestamp || new Date().toISOString()
        ),
        updated_at: String(item.updated_at || new Date().toISOString()),
        is_deleted: Boolean(item.is_deleted || false),
      })
    }
  }

  return migrated
}

// Data export utilities
export const createBackupData = (
  bookmarks: Bookmark[],
  metadata: AppMetadata
): ExportData => {
  return {
    bookmarks,
    metadata,
    exportedAt: new Date().toISOString(),
    version: '1.0.0',
  }
}

export const validateImportData = (
  data: unknown
): { valid: boolean; errors: string[] } => {
  const errors: string[] = []

  if (!data || typeof data !== 'object') {
    errors.push('Invalid data format')
    return { valid: false, errors }
  }

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>

    if (obj.bookmarks && !Array.isArray(obj.bookmarks)) {
      errors.push('Bookmarks must be an array')
    }

    if (Array.isArray(obj.bookmarks)) {
      obj.bookmarks.filter((bookmark: unknown, index: number) => {
        const sanitized = sanitizeBookmark(bookmark)
        if (!sanitized) {
          errors.push(`Invalid bookmark at index ${index}`)
          return true
        }
        return false
      })

      const invalidBookmarks = obj.bookmarks.filter(
        (bookmark: unknown) => !sanitizeBookmark(bookmark)
      )

      if (invalidBookmarks.length > 0) {
        errors.push(`Found ${invalidBookmarks.length} invalid bookmarks`)
      }
    }

    if (obj.metadata && !isValidMetadata(obj.metadata)) {
      const result = appMetadataSchema.safeParse(obj.metadata)
      if (!result.success) {
        errors.push(
          `Invalid metadata format: ${result.error.issues.map((e) => `${String(e.path.join('.'))}:  ${e.message}`).join(', ')}`
        )
      }
    }

    if (obj.views !== undefined && !Array.isArray(obj.views)) {
      errors.push('Views must be an array')
    } else if (Array.isArray(obj.views)) {
      const invalidViews = obj.views.filter((view) => {
        if (!view || typeof view !== 'object' || Array.isArray(view))
          return true
        const candidate = view as Record<string, unknown>
        return (
          typeof candidate.id !== 'string' ||
          typeof candidate.name !== 'string' ||
          typeof candidate.icon !== 'string' ||
          typeof candidate.color !== 'string' ||
          !(
            candidate.parentId === null ||
            typeof candidate.parentId === 'string'
          ) ||
          typeof candidate.sortOrder !== 'number' ||
          !['manual', 'dynamic'].includes(String(candidate.mode)) ||
          !Array.isArray(candidate.bookmarkIds) ||
          candidate.bookmarkIds.some((id) => typeof id !== 'string') ||
          !(
            candidate.criteria === null ||
            (typeof candidate.criteria === 'object' &&
              !Array.isArray(candidate.criteria))
          ) ||
          typeof candidate.pinned !== 'boolean' ||
          typeof candidate.system !== 'boolean' ||
          typeof candidate.createdAt !== 'string' ||
          typeof candidate.updatedAt !== 'string' ||
          typeof candidate.userId !== 'string'
        )
      })
      if (invalidViews.length > 0) {
        errors.push(`Found ${invalidViews.length} invalid views`)
      }
    }

    if (obj.tagCategories !== undefined) {
      const categories = obj.tagCategories as Record<string, unknown> | null
      if (
        !categories ||
        typeof categories !== 'object' ||
        !Array.isArray(categories.categories) ||
        categories.categories.some((category) => {
          if (
            !category ||
            typeof category !== 'object' ||
            Array.isArray(category)
          )
            return true
          const item = category as Record<string, unknown>
          return (
            typeof item.id !== 'string' ||
            typeof item.name !== 'string' ||
            typeof item.color !== 'string'
          )
        }) ||
        !categories.tagCategoryMappings ||
        typeof categories.tagCategoryMappings !== 'object' ||
        Array.isArray(categories.tagCategoryMappings) ||
        Object.values(categories.tagCategoryMappings).some(
          (value) => typeof value !== 'string'
        )
      ) {
        errors.push(
          'Tag categories must contain categories and tagCategoryMappings'
        )
      }
    }

    if (obj.settings !== undefined) {
      const settings = obj.settings as Record<string, unknown> | null
      if (
        !settings ||
        typeof settings !== 'object' ||
        Array.isArray(settings)
      ) {
        errors.push('Settings must be an object')
      } else if (
        ['extension', 'display', 'privacy'].some(
          (key) =>
            settings[key] !== undefined &&
            (!settings[key] ||
              typeof settings[key] !== 'object' ||
              Array.isArray(settings[key]))
        )
      ) {
        errors.push('Extension, display, and privacy settings must be objects')
      }
    }
  }

  return { valid: errors.length === 0, errors }
}

// Storage quota utilities
export const estimateStorageSize = (data: unknown): number => {
  try {
    return JSON.stringify(data).length
  } catch {
    return 0
  }
}

export const checkStorageQuota = async (): Promise<{
  available: number
  used: number
  quota: number
}> => {
  if ('storage' in navigator && 'estimate' in navigator.storage) {
    try {
      const estimate = await navigator.storage.estimate()
      return {
        available: estimate.quota ? estimate.quota - (estimate.usage || 0) : 0,
        used: estimate.usage || 0,
        quota: estimate.quota || 0,
      }
    } catch {
      // Fallback for browsers that don't support the API
      return { available: 5 * 1024 * 1024, used: 0, quota: 5 * 1024 * 1024 } // 5MB fallback
    }
  } else {
    // Fallback for browsers that don't support the API
    return { available: 5 * 1024 * 1024, used: 0, quota: 5 * 1024 * 1024 } // 5MB fallback
  }
}

// Data cleanup utilities
export const cleanupBookmarkData = (bookmarks: Bookmark[]): Bookmark[] => {
  // Remove duplicates by URL
  const seen = new Set<string>()
  const cleaned: Bookmark[] = []

  for (const bookmark of bookmarks) {
    if (!seen.has(bookmark.url)) {
      seen.add(bookmark.url)
      cleaned.push(bookmark)
    }
  }

  // Sort by creation date (newest first)
  return cleaned.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
}
