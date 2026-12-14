# Auto Import — Infrastructure Assessment

> Generated: 2026-05-14 | Purpose: Feasibility analysis for auto-import in Settings + Chrome Extension

---

## 1. Project Architecture Summary

| Layer | Technology |
|-------|------------|
| Framework | React 19.1 + TypeScript 5.8 |
| Build | Vite 7.1 |
| UI | Chakra UI v3 |
| State | Zustand 5 (with persist middleware) |
| Routing | React Router DOM 7 |
| Storage | Browser localStorage (single key: `x-bookmark-manager-data`) |
| Backend | None for bookmarks. Cloudflare Worker only for share links. |
| Testing | Vitest (unit) + Playwright (e2e) |

**Key constraint**: This is a privacy-first, purely client-side app. All bookmark data lives in the browser's localStorage. There is no server-side bookmark storage or sync API.

---

## 2. Chrome Extension — Current State

### 2.1 Location

The Chrome extension code is **NOT in this repository**. It is a separate project distributed via the [Chrome Web Store](https://chromewebstore.google.com/detail/bookmarkhub-twitter-bookm/dcaiaejmmijbpojelegojkihaegchnak).

The web app constant for the extension URL is in `src/constants/app.ts`.

### 2.2 Communication Protocol

The app and extension communicate via `window.postMessage`. The full protocol is implemented in `src/hooks/useInitializeApp.ts`.

| Message Type | Direction | Purpose |
|---|---|---|
| `X_CHECK_EXTENSION` | App → Extension | Ping to detect if extension is installed |
| `X_EXTENSION_READY` | Extension → App | Extension responds to detection ping |
| `X_REQUEST_SYNC` | App → Extension | App requests bookmark data from extension |
| `X_BOOKMARKS_UPDATED` | Extension → App | Extension has written data to localStorage; app should reload |

All messages from the extension carry `source: 'x-bookmark-manager-extension'`.

### 2.3 Data Flow on Extension Import

```
Extension reads X bookmarks
  → Extension writes data to localStorage key `x-bookmark-manager-data`
  → Extension posts `X_BOOKMARKS_UPDATED` via window.postMessage
  → App listener in useInitializeApp.ts detects the message
  → App calls bookmarkStore.initialize() + viewStore.loadViews()
  → Page reloads to reflect new data
```

The extension writes raw bookmark arrays. The app transforms them via `src/lib/xBookmarkTransform.ts` (X/Twitter-specific fields: `tweet_id`, `username`, `display_name`, `text`, `url`, `images`, `has_video`).

### 2.4 Extension Detection

On mount, `useInitializeApp.ts` sends `X_CHECK_EXTENSION` and waits 1 second for `X_EXTENSION_READY`. The result is stored in `settingsStore.extensionInstalled`.

---

## 3. Settings — Current State

### 3.1 Settings Page

**File**: `src/components/SettingsPage.tsx` (route: `/settings`)

Three collapsible sections:
1. **Extension Integration** — Auto-Sync Interval, Sync Notifications, Default Tags, Duplicate Handling, Auto-Open App, Default Collection
2. **Display & View** — Theme, Default Sorting
3. **Data Management** — Export (JSON/CSV/HTML), Clear All Data

### 3.2 Extension Settings Schema

**File**: `src/store/settingsStore.ts`

```ts
interface ExtensionSettings {
  autoSyncInterval: 'off' | '5min' | '15min' | '30min' | '1hour' | 'manual'
  syncNotifications: boolean
  defaultTags: string[]
  importDuplicates: 'skip' | 'replace' | 'keep-both'
  autoOpenApp: boolean
  defaultCollection: string | null
}
```

---

## 4. Import / Export — Current Implementation

### 4.1 Import Paths

| Path | Entry Point | Handler | Data Format |
|---|---|---|---|
| File import (JSON) | `SearchHeader.tsx`, `OnboardingScreen.tsx` | `dataManagement.importBookmarks(file)` | BookmarkHub export JSON |
| File import (ZIP) | `SearchHeader.tsx` | `useArchiveImport` hook | Twitter Archive ZIP |
| Extension sync | `useInitializeApp.ts` listener | `dataManagement.importXBookmarks(data)` | X/Twitter bookmark array |
| Demo data | Settings (Clear & Load Demo) | `dataManagement.loadDemoData()` | Static mock data |

### 4.2 Key Import Files

| File | Role |
|---|---|
| `src/store/bookmark/actions/dataManagement.ts` | Store actions: `importBookmarks`, `importXBookmarks`, `exportBookmarks`, `clearAllData` |
| `src/lib/xBookmarkTransform.ts` | Transforms X/Twitter JSON arrays into `BookmarkInsert` objects |
| `src/lib/dataValidation.ts` | Validates imported JSON structure before writing |
| `src/lib/localStorage.ts` | `LocalStorageService` — reads/writes `x-bookmark-manager-data` |
| `src/services/twitterArchiveImport/` | ZIP processing pipeline for Twitter archives |
| `src/hooks/useArchiveImport.ts` | Hook with progress tracking for archive imports |
| `src/lib/exportFormats.ts` | Export generators: JSON, CSV, HTML |

### 4.3 Export

Currently supports three formats via `src/lib/exportFormats.ts`:
- **JSON** — full store data download
- **CSV** — flat spreadsheet
- **HTML** — browser bookmark format

---

## 5. Auto-Sync — Current Implementation

### 5.1 What Exists

The `autoSyncInterval` setting is exposed in the UI and stored in the settings store. The implementation in `useInitializeApp.ts` (lines ~195-234):

- On app mount, checks if `autoSyncInterval` is not `off` or `manual`
- If active, sends `X_REQUEST_SYNC` to the extension (with 500ms delay)
- Skips if `hasBeenCleared` is true (user recently cleared data)
- Skips if `lastImportSource === 'file'` (user imported from file)

### 5.2 What's Missing

- **No periodic re-sync**: There is no `setInterval` loop. The sync happens once on mount. If the user leaves the app open for an hour, it won't re-sync even if `autoSyncInterval` is `5min`.
- **Duplicate handling is not wired**: `importDuplicates` setting exists but `importXBookmarks` in `dataManagement.ts` does not read or apply it.
- **No import progress UI**: Extension imports silently reload the page. No progress indicator or count of new bookmarks.
- **No native Chrome bookmark import**: The app only handles X/Twitter bookmark data. There is no code path for importing from `chrome.bookmarks` API.

---

## 6. Bookmark Data Model

**File**: `src/types/bookmark.ts`

```ts
interface Bookmark {
  id: number
  user_id: string
  title: string
  url: string
  description: string
  content: string
  thumbnail_url?: string
  favicon_url?: string
  author: string
  domain: string
  source_platform: string       // e.g., 'x', potentially 'chrome'
  source_id?: string
  engagement_score: number
  is_starred: boolean
  is_read: boolean
  is_archived: boolean
  is_shared: boolean
  shared_at?: string
  is_deleted: boolean
  deleted_at?: string
  tags: string[]
  collections: string[]
  primaryCollection?: string
  metadata?: XTwitterMetadata | GenericWebMetadata
  _isDemo?: boolean
  created_at: string
  updated_at: string
}
```

The `source_platform` field supports differentiating bookmark origins. Currently used for `'x'` (Twitter/X). A new value (e.g., `'chrome'`) could be added for browser bookmark imports.

---

## 7. Key Files Reference

| File | Description |
|---|---|
| `src/hooks/useInitializeApp.ts` | Extension message listener, detection, auto-sync trigger |
| `src/store/settingsStore.ts` | All settings state including extension config |
| `src/store/bookmark/actions/dataManagement.ts` | Import/export store actions |
| `src/store/bookmarkStore.ts` | Main bookmark store (Zustand) |
| `src/types/bookmark.ts` | Bookmark + BookmarkInsert type definitions |
| `src/lib/localStorage.ts` | Storage service (single localStorage key) |
| `src/lib/xBookmarkTransform.ts` | X/Twitter data transformer |
| `src/lib/dataValidation.ts` | Import validation logic |
| `src/lib/exportFormats.ts` | Export format generators |
| `src/components/SettingsPage.tsx` | Settings UI |
| `src/components/SearchHeader.tsx` | Import button + file picker |
| `src/constants/app.ts` | Extension Web Store URL |
| `tests/e2e/extension-import.spec.ts` | E2E test for extension postMessage protocol |

---

## 8. Feasibility Assessment: Auto Import

### 8.1 Settings-Side (Web App)

| Feature | Feasibility | Effort | Notes |
|---|---|---|---|
| Periodic re-sync via `setInterval` | **Ready** | Low | `autoSyncInterval` setting exists, just needs a loop in `useInitializeApp.ts` |
| Wire duplicate handling | **Ready** | Medium | Setting exists, needs implementation in `dataManagement.ts` |
| Import progress UI | **Ready** | Medium | Toast or progress bar during extension imports |
| Native Chrome bookmark import | **Not possible from web app** | N/A | Requires a browser extension; web apps cannot access `chrome.bookmarks` |

### 8.2 Chrome Extension-Side

| Feature | Feasibility | Effort | Notes |
|---|---|---|---|
| Read `chrome.bookmarks` API | **Ready** | Low | Standard Manifest V3 permission: `"bookmarks"` |
| Push to app via postMessage | **Ready** | Low | Protocol already exists; reuse `X_BOOKMARKS_UPDATED` |
| Periodic background sync | **Ready** | Medium | Use `chrome.alarms` API for periodic background tasks |
| Watch for bookmark changes | **Ready** | Low | `chrome.bookmarks.onCreated` / `onChanged` / `onRemoved` listeners |
| Auto-push on new bookmark | **Ready** | Medium | Event-driven: listener fires → transform → write localStorage → postMessage |

### 8.3 Decision Points

1. **Extension source access**: The Chrome extension is in a separate repository. You need either:
   - Access to modify the existing extension, OR
   - A new extension added to this repo (`extension/` directory)

2. **Auto-import scope**: "Auto import" could mean:
   - **A)** Periodic sync of X/Twitter bookmarks (existing extension, just add `setInterval` in the web app) — **Low effort**
   - **B)** Auto-import of native browser bookmarks (Chrome/Firefox bookmarks bar, etc.) — **Requires extension changes, medium effort**
   - **C)** Real-time watch + push on any new browser bookmark — **Requires extension with `chrome.bookmarks.onCreated` listener, medium effort**

3. **Data format**: For native Chrome bookmark import, you'd need a new transformer (like `xBookmarkTransform.ts` but for `chrome.bookmarks.BookmarkTreeNode` → `BookmarkInsert`). The `source_platform` field can be set to `'chrome'`.

---

## 9. Recommended Approach

### Phase 1: Fix existing auto-sync (web app only)
- Add `setInterval` loop in `useInitializeApp.ts` that re-sends `X_REQUEST_SYNC` based on `autoSyncInterval`
- Wire `importDuplicates` setting into `importXBookmarks` in `dataManagement.ts`
- Add import progress feedback (toast with bookmark count)

### Phase 2: Chrome bookmark auto-import (extension required)
- Add `"bookmarks"` permission to the Chrome extension manifest
- Implement `chrome.bookmarks.getTree()` reader
- Create `chromeBookmarkTransform.ts` (like `xBookmarkTransform.ts`) mapping `BookmarkTreeNode` → `BookmarkInsert`
- Reuse the existing postMessage protocol to push to the web app
- Optionally use `chrome.alarms` for periodic background sync or `chrome.bookmarks.onCreated` for real-time push

### Phase 3: Settings UI for auto-import
- Add "Browser Bookmarks" source option in Extension Integration settings
- Add toggle for "Auto-import new browser bookmarks" (real-time via `onCreated`)
- Add folder picker (which Chrome bookmark folders to monitor)
