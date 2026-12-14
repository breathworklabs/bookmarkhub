import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Bookmark } from '@/types/bookmark'
import BookmarkCard from './BookmarkCard/BookmarkCard'

interface Props {
  onEnd: () => void
  bookmarks: Bookmark[]
  viewport: RefObject<HTMLDivElement | null>
}

const ESTIMATED_HEIGHT = 380
interface Layout {
  columns: number
  gap: number
  firstIndex: number
}

const VirtualBookmarkGrid = memo(({ bookmarks, viewport, onEnd }: Props) => {
  const container = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<Layout>()
  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    const update = () => {
      const gap = window.matchMedia('(min-width: 48rem)').matches ? 16 : 12
      const columns = Math.max(
        1,
        Math.floor((element.clientWidth + gap) / (300 + gap))
      )
      if (columns === layout?.columns && gap === layout.gap) return

      // Regroup around the first visible bookmark rather than the previous pixel offset.
      const top = viewport.current?.getBoundingClientRect().top ?? 0
      const first = Array.from(
        element.querySelectorAll<HTMLElement>('[data-first-index]')
      ).find((row) => row.getBoundingClientRect().bottom > top)
      setLayout({
        columns,
        gap,
        firstIndex: Number(first?.dataset.firstIndex ?? 0),
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [layout, viewport])

  return (
    <div ref={container}>
      {layout && (
        <GridRows
          key={layout.columns}
          bookmarks={bookmarks}
          viewport={viewport}
          onEnd={onEnd}
          {...layout}
        />
      )}
    </div>
  )
})

function GridRows({
  onEnd,
  bookmarks,
  viewport,
  columns,
  gap,
  firstIndex,
}: Props & Layout) {
  const getItemKey = useCallback(
    (row: number) => `${columns}:${bookmarks[row * columns].id}`,
    [bookmarks, columns]
  )

  const rows = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: Math.ceil(bookmarks.length / columns),
    getScrollElement: () => viewport.current,
    estimateSize: () => ESTIMATED_HEIGHT,
    initialOffset: () =>
      Math.floor(firstIndex / columns) * (ESTIMATED_HEIGHT + gap),
    getItemKey,
    gap,
    overscan: 1,
    useFlushSync: false,
  })

  // A DOM sentinel can move between frames as variable-height rows are measured.
  // Use the visible range (excluding overscan) to request the next page instead.
  const visibleRows = rows.getVirtualItems()
  const atEnd = rows.range?.endIndex === rows.options.count - 1
  useEffect(() => {
    if (atEnd) onEnd()
  }, [atEnd, onEnd])

  return (
    <div
      style={{
        position: 'relative',
        height: rows.getTotalSize(),
        marginBottom: 16,
      }}
    >
      {visibleRows.map((row) => {
        const start = row.index * columns
        return (
          <div
            key={row.key}
            ref={rows.measureElement}
            data-index={row.index}
            data-first-index={start}
            style={{
              position: 'absolute',
              top: row.start,
              width: '100%',
              display: 'grid',
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              gap,
            }}
          >
            {bookmarks.slice(start, start + columns).map((bookmark) => (
              <BookmarkCard key={bookmark.id} bookmark={bookmark} />
            ))}
          </div>
        )
      })}
    </div>
  )
}
VirtualBookmarkGrid.displayName = 'VirtualBookmarkGrid'
export default VirtualBookmarkGrid
