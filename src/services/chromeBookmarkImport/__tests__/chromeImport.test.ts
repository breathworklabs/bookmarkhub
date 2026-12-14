import { describe, it, expect } from 'vitest'
import { parseChromeBookmarks, detectBrowser, validateBookmarkFile } from '../htmlParser'
import { transformChromeBookmark, transformChromeBookmarks } from '../dataTransformer'
import type { ParsedChromeBookmark } from '../types'

const CHROME_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1609459200" LAST_MODIFIED="1609545600" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.com" ADD_DATE="1609459200" ICON="data:image/png;base64,abc">Example Site</A>
        <DT><A HREF="https://github.com" ADD_DATE="1609545600">GitHub</A>
        <DT><H3 ADD_DATE="1609632000" LAST_MODIFIED="1609718400">Development</H3>
        <DL><p>
            <DT><A HREF="https://react.dev" ADD_DATE="1609632000">React Docs</A>
            <DT><A HREF="https://typescriptlang.org" ADD_DATE="1609718400">TypeScript</A>
        </DL><p>
    </DL><p>
    <DT><H3 ADD_DATE="1609804800" LAST_MODIFIED="1609891200">Other bookmarks</H3>
    <DL><p>
        <DT><A HREF="https://news.ycombinator.com" ADD_DATE="1609804800">Hacker News</A>
    </DL><p>
</DL><p>`

const FIREFOX_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks Menu</H1>
<DL><p>
    <DT><A HREF="https://mozilla.org" ADD_DATE="1609459200" TAGS="web,browser">Mozilla</A>
</DL><p>`

const EMPTY_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>`

const MINIMAL_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<H1>Bookmarks</H1>
<DL><p>
    <DT><A HREF="https://single.com" ADD_DATE="1000000000">Single Bookmark</A>
</DL><p>`

describe('chromeBookmarkImport', () => {
  describe('validateBookmarkFile', () => {
    it('accepts .html files', () => {
      const file = new File([''], 'bookmarks.html', { type: 'text/html' })
      expect(validateBookmarkFile(file)).toEqual({ valid: true })
    })

    it('accepts .htm files', () => {
      const file = new File([''], 'bookmarks.htm', { type: 'text/html' })
      expect(validateBookmarkFile(file)).toEqual({ valid: true })
    })

    it('rejects non-HTML files', () => {
      const file = new File([''], 'data.json', { type: 'application/json' })
      const result = validateBookmarkFile(file)
      expect(result.valid).toBe(false)
      expect(result.error).toContain('Invalid file type')
    })

    it('rejects oversized files', () => {
      const file = new File([''], 'big.html')
      Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 })
      const result = validateBookmarkFile(file)
      expect(result.valid).toBe(false)
      expect(result.error).toContain('too large')
    })
  })

  describe('detectBrowser', () => {
    it('detects Chrome', () => {
      expect(detectBrowser(CHROME_HTML)).toBe('chrome')
    })

    it('detects Firefox', () => {
      expect(detectBrowser(FIREFOX_HTML)).toBe('firefox')
    })

    it('returns unknown for unrecognized format', () => {
      expect(detectBrowser('<html><body>hello</body></html>')).toBe('unknown')
    })
  })

  describe('parseChromeBookmarks', () => {
    it('parses all bookmarks from Chrome HTML', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      expect(result.totalBookmarks).toBe(5)
      expect(result.bookmarks).toHaveLength(5)
    })

    it('preserves folder paths', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      const reactBookmark = result.bookmarks.find((b) => b.url === 'https://react.dev')
      expect(reactBookmark).toBeDefined()
      expect(reactBookmark!.folderPath).toEqual([
        'Bookmarks bar',
        'Development',
      ])
    })

    it('extracts favicons', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      const exampleBookmark = result.bookmarks.find(
        (b) => b.url === 'https://example.com'
      )
      expect(exampleBookmark!.icon).toBe('data:image/png;base64,abc')
    })

    it('extracts addDate timestamps', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      const exampleBookmark = result.bookmarks.find(
        (b) => b.url === 'https://example.com'
      )
      expect(exampleBookmark!.addDate).toBe(1609459200)
    })

    it('handles bookmarks with no icon', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      const githubBookmark = result.bookmarks.find(
        (b) => b.url === 'https://github.com'
      )
      expect(githubBookmark!.icon).toBeUndefined()
    })

    it('parses tags from Firefox format', () => {
      const result = parseChromeBookmarks(FIREFOX_HTML)
      const mozilla = result.bookmarks.find((b) => b.url === 'https://mozilla.org')
      expect(mozilla!.tags).toEqual(['web', 'browser'])
    })

    it('skips javascript: URLs', () => {
      const htmlWithJs = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<H1>Bookmarks</H1>
<DL><p>
    <DT><A HREF="javascript:void(0)">JS Link</A>
    <DT><A HREF="https://valid.com">Valid</A>
</DL><p>`
      const result = parseChromeBookmarks(htmlWithJs)
      expect(result.totalBookmarks).toBe(1)
      expect(result.bookmarks[0].url).toBe('https://valid.com')
    })

    it('throws on empty bookmark file', () => {
      expect(() => parseChromeBookmarks(EMPTY_HTML)).toThrow(
        'No bookmark list found'
      )
    })

    it('handles a single bookmark', () => {
      const result = parseChromeBookmarks(MINIMAL_HTML)
      expect(result.totalBookmarks).toBe(1)
      expect(result.bookmarks[0].title).toBe('Single Bookmark')
    })

    it('builds folder tree', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      expect(result.folders.length).toBeGreaterThan(0)
      const toolbar = result.folders.find((f) => f.isToolbar)
      expect(toolbar).toBeDefined()
      expect(toolbar!.name).toBe('Bookmarks bar')
    })

    it('detects browser correctly during parse', () => {
      const result = parseChromeBookmarks(CHROME_HTML)
      expect(result.detectedBrowser).toBe('chrome')
    })
  })

  describe('transformChromeBookmark', () => {
    const baseBookmark: ParsedChromeBookmark = {
      title: 'Test Site',
      url: 'https://example.com',
      addDate: 1609459200,
      folderPath: ['Bookmarks bar', 'Tech'],
    }

    it('maps title and url', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.title).toBe('Test Site')
      expect(result.url).toBe('https://example.com')
    })

    it('extracts domain', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.domain).toBe('example.com')
    })

    it('sets source_platform to chrome_import', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.source_platform).toBe('chrome_import')
    })

    it('derives tags from folder path', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.tags).toContain('Browser Import')
      expect(result.tags).toContain('Tech')
    })

    it('sets collection from deepest folder', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.collections).toContain('Tech')
      expect(result.primaryCollection).toBe('Tech')
    })

    it('defaults to uncategorized when no folder', () => {
      const noFolder: ParsedChromeBookmark = {
        title: 'Test',
        url: 'https://test.com',
        folderPath: [],
      }
      const result = transformChromeBookmark(noFolder)
      expect(result.collections).toContain('uncategorized')
      expect(result.primaryCollection).toBe('uncategorized')
    })

    it('preserves favicon from icon field', () => {
      const withIcon: ParsedChromeBookmark = {
        title: 'Test',
        url: 'https://test.com',
        icon: 'data:image/png;base64,abc',
        folderPath: [],
      }
      const result = transformChromeBookmark(withIcon)
      expect(result.favicon_url).toBe('data:image/png;base64,abc')
    })

    it('falls back to Google favicon service when no icon', () => {
      const noIcon: ParsedChromeBookmark = {
        title: 'Test',
        url: 'https://test.com',
        folderPath: [],
      }
      const result = transformChromeBookmark(noIcon)
      expect(result.favicon_url).toBe(
        'https://www.google.com/s2/favicons?domain=test.com&sz=128'
      )
    })

    it('sets thumbnail_url to Thum.io screenshot URL', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.thumbnail_url).toBe(
        'https://image.thum.io/get/width/400/crop/800/https://example.com'
      )
    })

    it('prefers Chrome favicon over Google fallback', () => {
      const withIcon: ParsedChromeBookmark = {
        title: 'Test',
        url: 'https://test.com',
        icon: 'data:image/png;base64,xyz',
        folderPath: [],
      }
      const result = transformChromeBookmark(withIcon)
      expect(result.favicon_url).toBe('data:image/png;base64,xyz')
      expect(result.favicon_url).not.toContain('google.com')
    })

    it('merges TAGS attribute with folder-derived tags', () => {
      const withTags: ParsedChromeBookmark = {
        title: 'Test',
        url: 'https://test.com',
        tags: ['react', 'frontend'],
        folderPath: ['Dev'],
      }
      const result = transformChromeBookmark(withTags)
      expect(result.tags).toContain('Browser Import')
      expect(result.tags).toContain('Dev')
      expect(result.tags).toContain('react')
      expect(result.tags).toContain('frontend')
    })

    it('sets metadata platform to web', () => {
      const result = transformChromeBookmark(baseBookmark)
      expect(result.metadata).toBeDefined()
      expect((result.metadata as Record<string, unknown>)?.platform).toBe('web')
    })
  })

  describe('transformChromeBookmarks', () => {
    it('transforms an array of bookmarks', () => {
      const bookmarks: ParsedChromeBookmark[] = [
        { title: 'A', url: 'https://a.com', folderPath: [] },
        { title: 'B', url: 'https://b.com', folderPath: ['Folder'] },
      ]
      const result = transformChromeBookmarks(bookmarks)
      expect(result).toHaveLength(2)
      expect(result[0].title).toBe('A')
      expect(result[1].title).toBe('B')
    })

    it('skips bookmarks with invalid URLs', () => {
      const bookmarks: ParsedChromeBookmark[] = [
        { title: 'Valid', url: 'https://valid.com', folderPath: [] },
        { title: 'Invalid', url: 'not-a-url', folderPath: [] },
      ]
      const result = transformChromeBookmarks(bookmarks)
      expect(result).toHaveLength(1)
    })

    it('calls progress callback', () => {
      const bookmarks: ParsedChromeBookmark[] = Array.from(
        { length: 60 },
        (_, i) => ({
          title: `B${i}`,
          url: `https://b${i}.com`,
          folderPath: [],
        })
      )
      const progressCalls: string[] = []
      transformChromeBookmarks(bookmarks, 'local-user', (p) => {
        progressCalls.push(p.phase)
      })
      expect(progressCalls).toContain('transforming')
    })
  })
})
