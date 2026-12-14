/**
 * Types for Chrome Bookmark Import Service
 * Parses Netscape Bookmark HTML files exported from Chrome/Firefox/Edge
 */

import type { BookmarkInsert } from '@/types/bookmark'

export interface ParsedChromeBookmark {
  title: string
  url: string
  /** Unix timestamp in seconds from ADD_DATE attribute */
  addDate?: number
  /** Base64 favicon data URI from ICON attribute */
  icon?: string
  /** Comma-separated tags from TAGS attribute (Firefox exports include these) */
  tags?: string[]
  /**
   * Folder hierarchy from root to parent, e.g.
   * ["Bookmarks bar", "Development", "React"] = nested 3 levels deep
   */
  folderPath: string[]
}

export interface ParsedChromeFolder {
  name: string
  addDate?: number
  lastModified?: number
  isToolbar: boolean
  bookmarks: ParsedChromeBookmark[]
  folders: ParsedChromeFolder[]
}

export interface ChromeParseResult {
  folders: ParsedChromeFolder[]
  bookmarks: ParsedChromeBookmark[]
  totalBookmarks: number
  totalFolders: number
  detectedBrowser: 'chrome' | 'firefox' | 'safari' | 'unknown'
}

export interface ChromeImportProgress {
  phase: 'parsing' | 'transforming' | 'saving' | 'complete' | 'error'
  current: number
  total: number
  message: string
}

export interface ChromeImportResult {
  success: boolean
  imported: number
  skipped: number
  errors: string[]
  bookmarks?: BookmarkInsert[]
}

export type ChromeProgressCallback = (progress: ChromeImportProgress) => void
