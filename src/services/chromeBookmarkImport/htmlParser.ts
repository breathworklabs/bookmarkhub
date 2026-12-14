import { ImportExportError } from '@/utils/errorHandling'
import type {
  ParsedChromeBookmark,
  ParsedChromeFolder,
  ChromeParseResult,
  ChromeProgressCallback,
} from './types'

const MAX_FILE_SIZE = 50 * 1024 * 1024

export function validateBookmarkFile(file: File): {
  valid: boolean
  error?: string
} {
  if (file.size > MAX_FILE_SIZE) {
    return {
      valid: false,
      error: `File too large: ${Math.round(file.size / 1024 / 1024)}MB (max: ${MAX_FILE_SIZE / 1024 / 1024}MB)`,
    }
  }

  const name = file.name.toLowerCase()
  if (!name.endsWith('.html') && !name.endsWith('.htm')) {
    return {
      valid: false,
      error: 'Invalid file type. Only .html files are supported.',
    }
  }

  return { valid: true }
}

export function detectBrowser(htmlContent: string): ChromeParseResult['detectedBrowser'] {
  const upper = htmlContent.substring(0, 2000).toUpperCase()

  if (upper.includes('<H1>BOOKMARKS MENU</H1>')) return 'firefox'
  if (upper.includes('<H1>BOOKMARKS</H1>')) return 'chrome'

  const lower = htmlContent.substring(0, 2000).toLowerCase()
  if (lower.includes('folded=')) return 'safari'

  return 'unknown'
}

export function parseChromeBookmarks(
  htmlContent: string,
  onProgress?: ChromeProgressCallback
): ChromeParseResult {
  onProgress?.({
    phase: 'parsing',
    current: 0,
    total: 100,
    message: 'Parsing bookmark HTML...',
  })

  const detectedBrowser = detectBrowser(htmlContent)

  const parser = new DOMParser()
  const doc = parser.parseFromString(htmlContent, 'text/html')

  const rootDl = doc.querySelector('DL')
  if (!rootDl) {
    throw ImportExportError.importFailed(
      'No bookmark list found. Ensure this is a valid browser bookmark export file.'
    )
  }

  onProgress?.({
    phase: 'parsing',
    current: 20,
    total: 100,
    message: 'Extracting bookmarks and folders...',
  })

  const allBookmarks: ParsedChromeBookmark[] = []
  let totalFolders = 0

  function parseDt(dt: Element, folderPath: string[]): void {
    const children = dt.children

    for (let i = 0; i < children.length; i++) {
      const child = children[i]

      if (child.tagName === 'H3') {
        totalFolders++
        const folderName = child.textContent?.trim() || 'Unnamed Folder'
        const newPath = [...folderPath, folderName]

        const nextDl = findNextDl(dt, i)
        if (nextDl) {
          parseDl(nextDl, newPath)
        }
      } else if (child.tagName === 'A') {
        const bookmark = parseBookmarkAnchor(child, folderPath)
        if (bookmark) {
          allBookmarks.push(bookmark)
        }
      }
    }
  }

  function parseDl(dl: Element, folderPath: string[]): void {
    const dts = dl.querySelectorAll(':scope > DT')
    for (const dt of dts) {
      parseDt(dt, folderPath)
    }
  }

  function findNextDl(parentDt: Element, h3Index: number): Element | null {
    const allChildren = Array.from(parentDt.children)
    for (let j = h3Index + 1; j < allChildren.length; j++) {
      if (allChildren[j].tagName === 'DL') return allChildren[j]
    }
    return null
  }

  function parseBookmarkAnchor(
    anchor: Element,
    folderPath: string[]
  ): ParsedChromeBookmark | null {
    const url = anchor.getAttribute('HREF') || ''
    const title = anchor.textContent?.trim() || ''

    if (!url || url.startsWith('javascript:') || url.startsWith('place:')) {
      return null
    }

    const addDateStr = anchor.getAttribute('ADD_DATE')
    const addDate = addDateStr ? parseInt(addDateStr, 10) : undefined

    const icon = anchor.getAttribute('ICON') || undefined

    const tagsStr = anchor.getAttribute('TAGS')
    const tags = tagsStr
      ? tagsStr
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined

    return {
      title: title || url,
      url,
      addDate: addDate && !isNaN(addDate) ? addDate : undefined,
      icon,
      tags: tags && tags.length > 0 ? tags : undefined,
      folderPath,
    }
  }

  parseDl(rootDl, [])

  onProgress?.({
    phase: 'parsing',
    current: 80,
    total: 100,
    message: 'Building folder structure...',
  })

  const folders = buildFolderTree(rootDl, [])

  onProgress?.({
    phase: 'parsing',
    current: 100,
    total: 100,
    message: `Parsed ${allBookmarks.length} bookmarks in ${totalFolders} folders`,
  })

  return {
    folders,
    bookmarks: allBookmarks,
    totalBookmarks: allBookmarks.length,
    totalFolders,
    detectedBrowser,
  }
}

function buildFolderTree(
  dl: Element,
  parentPath: string[]
): ParsedChromeFolder[] {
  const folders: ParsedChromeFolder[] = []
  const dts = dl.querySelectorAll(':scope > DT')

  for (const dt of dts) {
    const h3 = dt.querySelector(':scope > H3')
    if (!h3) continue

    const name = h3.textContent?.trim() || 'Unnamed Folder'
    const isToolbar =
      h3.getAttribute('PERSONAL_TOOLBAR_FOLDER') === 'true' ||
      h3.getAttribute('personal_toolbar_folder') === 'true'

    const addDateStr = h3.getAttribute('ADD_DATE')
    const lastModStr = h3.getAttribute('LAST_MODIFIED')

    const childDl = dt.querySelector(':scope > DL')

    const bookmarks: ParsedChromeBookmark[] = []
    const childFolders: ParsedChromeFolder[] = []
    const currentPath = [...parentPath, name]

    if (childDl) {
      const childDts = childDl.querySelectorAll(':scope > DT')
      for (const childDt of childDts) {
        const childH3 = childDt.querySelector(':scope > H3')
        const childA = childDt.querySelector(':scope > A')

        if (childA) {
          const bm = parseBookmarkAnchorSimple(childA, currentPath)
          if (bm) bookmarks.push(bm)
        } else if (childH3 && childDt.querySelector(':scope > DL')) {
          const subFolders = buildFolderTree(childDl, currentPath)
          childFolders.push(...subFolders)
        }
      }
    }

    folders.push({
      name,
      addDate: addDateStr ? parseInt(addDateStr, 10) : undefined,
      lastModified: lastModStr ? parseInt(lastModStr, 10) : undefined,
      isToolbar,
      bookmarks,
      folders: childFolders,
    })
  }

  return folders
}

function parseBookmarkAnchorSimple(
  anchor: Element,
  folderPath: string[]
): ParsedChromeBookmark | null {
  const url = anchor.getAttribute('HREF') || ''
  const title = anchor.textContent?.trim() || ''

  if (!url || url.startsWith('javascript:') || url.startsWith('place:')) {
    return null
  }

  const addDateStr = anchor.getAttribute('ADD_DATE')
  const icon = anchor.getAttribute('ICON') || undefined
  const tagsStr = anchor.getAttribute('TAGS')
  const tags = tagsStr
    ? tagsStr
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : undefined

  return {
    title: title || url,
    url,
    addDate: addDateStr ? parseInt(addDateStr, 10) : undefined,
    icon,
    tags: tags && tags.length > 0 ? tags : undefined,
    folderPath,
  }
}
