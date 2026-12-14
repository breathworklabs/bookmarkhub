import type { BookmarkInsert, GenericWebMetadata } from '@/types/bookmark'
import type { ParsedChromeBookmark, ChromeProgressCallback } from './types'
import { DataProcessingService } from '@/services/dataProcessingService'

function deriveTagsFromFolder(folderPath: string[]): string[] {
  const tags: string[] = ['Browser Import']

  if (folderPath.length > 0) {
    tags.push(folderPath[folderPath.length - 1])
  }

  return [...new Set(tags)]
}

export function transformChromeBookmark(
  bookmark: ParsedChromeBookmark,
  userId: string = 'local-user'
): BookmarkInsert {
  const domain = DataProcessingService.extractDomain(bookmark.url) || 'unknown'
  const title =
    DataProcessingService.createTitleFromText(bookmark.title, 80) ||
    'Untitled Bookmark'

  const folderTags = deriveTagsFromFolder(bookmark.folderPath)
  const allTags = bookmark.tags
    ? [...new Set([...folderTags, ...bookmark.tags])]
    : folderTags

  const metadata: GenericWebMetadata = {
    platform: 'web',
    source: 'chrome_bookmark_import',
    originalAddDate: bookmark.addDate,
    folderPath: bookmark.folderPath,
    importedAt: new Date().toISOString(),
  }

  // Thum.io: deterministic screenshot URL, no API call at import — LazyImage handles errors
  const thumbnailUrl = `https://image.thum.io/get/width/400/crop/800/${bookmark.url}`

  // Prefer Chrome's base64 favicon; fall back to Google's favicon service
  const faviconUrl = bookmark.icon || `https://www.google.com/s2/favicons?domain=${domain}&sz=128`

  return {
    user_id: userId,
    title,
    url: bookmark.url,
    description: title,
    content: title,
    thumbnail_url: thumbnailUrl,
    favicon_url: faviconUrl,
    author: domain,
    domain,
    source_platform: 'chrome_import',
    engagement_score: 0,
    is_starred: false,
    is_read: false,
    is_archived: false,
    is_shared: false,
    tags: allTags,
    collections: bookmark.folderPath.length > 0
      ? [bookmark.folderPath[bookmark.folderPath.length - 1]]
      : ['uncategorized'],
    primaryCollection:
      bookmark.folderPath.length > 0
        ? bookmark.folderPath[bookmark.folderPath.length - 1]
        : 'uncategorized',
    metadata,
  }
}

export function transformChromeBookmarks(
  bookmarks: ParsedChromeBookmark[],
  userId: string = 'local-user',
  onProgress?: ChromeProgressCallback
): BookmarkInsert[] {
  const transformed: BookmarkInsert[] = []
  const errors: string[] = []

  onProgress?.({
    phase: 'transforming',
    current: 0,
    total: bookmarks.length,
    message: 'Transforming bookmarks...',
  })

  for (let i = 0; i < bookmarks.length; i++) {
    try {
      const result = transformChromeBookmark(bookmarks[i], userId)
      if (DataProcessingService.validateUrl(result.url)) {
        transformed.push(result)
      } else {
        errors.push(`Skipping invalid URL: ${bookmarks[i].url}`)
      }

      if (i % 50 === 0) {
        onProgress?.({
          phase: 'transforming',
          current: i,
          total: bookmarks.length,
          message: `Transformed ${i}/${bookmarks.length} bookmarks...`,
        })
      }
    } catch (error) {
      errors.push(
        `Failed to transform bookmark ${i}: ${error instanceof Error ? error.message : 'Unknown error'}`
      )
    }
  }

  onProgress?.({
    phase: 'transforming',
    current: bookmarks.length,
    total: bookmarks.length,
    message: `Transformed ${transformed.length} bookmarks`,
  })

  return transformed
}
