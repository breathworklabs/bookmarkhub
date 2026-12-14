import { validateBookmarkFile, parseChromeBookmarks } from './htmlParser'
import { transformChromeBookmarks } from './dataTransformer'
import { ImportExportError } from '@/utils/errorHandling'
import type { ChromeImportResult, ChromeProgressCallback } from './types'

export async function importChromeBookmarks(
  file: File,
  userId: string = 'local-user',
  onProgress?: ChromeProgressCallback
): Promise<ChromeImportResult> {
  try {
    const validation = validateBookmarkFile(file)
    if (!validation.valid) {
      throw ImportExportError.invalidFormat(
        validation.error || 'Invalid bookmark file'
      )
    }

    onProgress?.({
      phase: 'parsing',
      current: 0,
      total: 100,
      message: 'Reading file...',
    })

    const htmlContent = await readFileAsText(file)

    const parseResult = parseChromeBookmarks(htmlContent, onProgress)

    if (parseResult.totalBookmarks === 0) {
      throw ImportExportError.importFailed('No bookmarks found in file')
    }

    const bookmarks = transformChromeBookmarks(
      parseResult.bookmarks,
      userId,
      onProgress
    )

    onProgress?.({
      phase: 'complete',
      current: bookmarks.length,
      total: bookmarks.length,
      message: `Successfully imported ${bookmarks.length} bookmarks from ${parseResult.detectedBrowser}`,
    })

    return {
      success: true,
      imported: bookmarks.length,
      skipped: parseResult.totalBookmarks - bookmarks.length,
      errors: [],
      bookmarks,
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error'

    onProgress?.({
      phase: 'error',
      current: 0,
      total: 0,
      message: errorMessage,
    })

    return {
      success: false,
      imported: 0,
      skipped: 0,
      errors: [errorMessage],
    }
  }
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () =>
      reject(ImportExportError.importFailed('Failed to read file'))
    reader.readAsText(file)
  })
}

export { validateBookmarkFile } from './htmlParser'
export type {
  ChromeImportResult,
  ChromeImportProgress,
  ChromeProgressCallback,
  ChromeParseResult,
  ParsedChromeBookmark,
  ParsedChromeFolder,
} from './types'
