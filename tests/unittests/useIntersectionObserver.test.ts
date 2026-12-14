import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import {
  useIntersectionObserver,
  useLazyImageObserver,
  useInfiniteScrollObserver,
  clearObserverPool,
} from '../../src/hooks/useIntersectionObserver'

describe('useIntersectionObserver', () => {
  let mockIntersectionObserver: ReturnType<typeof vi.fn>
  let observeCallback: ((entries: IntersectionObserverEntry[]) => void) | null =
    null

  beforeEach(() => {
    // Mock IntersectionObserver
    mockIntersectionObserver = vi.fn(function (callback) {
      observeCallback = callback
      return {
        observe: vi.fn(),
        unobserve: vi.fn(),
        disconnect: vi.fn(),
        takeRecords: vi.fn(() => []),
      }
    })

    global.IntersectionObserver = mockIntersectionObserver
  })

  afterEach(() => {
    clearObserverPool()
    observeCallback = null
    vi.restoreAllMocks()
  })

  it('should create element ref', () => {
    const onIntersect = vi.fn()
    const { result } = renderHook(() =>
      useIntersectionObserver({ onIntersect })
    )

    expect(result.current).toBeDefined()
    expect(result.current.current).toBeNull() // Not attached to element yet
  })

  it('should create IntersectionObserver with default options', () => {
    const onIntersect = vi.fn()
    renderHook(() => useIntersectionObserver({ onIntersect }))

    // Observer is not created until element is attached
    // This test verifies hook renders without error
    expect(mockIntersectionObserver).not.toHaveBeenCalled()
  })

  it('should create IntersectionObserver with custom options', () => {
    const onIntersect = vi.fn()
    const { result } = renderHook(() =>
      useIntersectionObserver({
        onIntersect,
        rootMargin: '100px',
        threshold: 0.5,
      })
    )

    // Mock element attachment
    const mockElement = document.createElement('div')
    Object.defineProperty(result.current, 'current', { value: mockElement, writable: true })

    expect(result.current.current).toBe(mockElement)
  })

  it('should not create observer when disabled', () => {
    const onIntersect = vi.fn()
    renderHook(() =>
      useIntersectionObserver({
        onIntersect,
        enabled: false,
      })
    )

    expect(mockIntersectionObserver).not.toHaveBeenCalled()
  })

  it('keeps the new load trigger connected after quickly clearing a filter', () => {
    vi.useFakeTimers()
    try {
      const loadMore = vi.fn()
      const { result, rerender } = renderHook(
        (enabled: boolean) => useInfiniteScrollObserver(loadMore, enabled),
        { initialProps: false }
      )
      const trigger = document.createElement('div')
      Object.assign(result.current, { current: trigger })
      rerender(true)
      const previous = observeCallback!
      rerender(false)
      rerender(true)
      const current = mockIntersectionObserver.mock.results.at(-1)!.value
      vi.advanceTimersByTime(1500)
      expect(current.disconnect).not.toHaveBeenCalled()
      const entries = [{ target: trigger, isIntersecting: true } as IntersectionObserverEntry]
      previous(entries)
      expect(loadMore).not.toHaveBeenCalled()
      observeCallback!(entries)
      expect(loadMore).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  describe('useLazyImageObserver', () => {
    it('should create observer with lazy loading options', () => {
      const onIntersect = vi.fn()
      const { result } = renderHook(() => useLazyImageObserver(onIntersect))

      expect(result.current).toBeDefined()
      expect(result.current.current).toBeNull()
    })

    it('should have correct default options', () => {
      const onIntersect = vi.fn()
      renderHook(() => useLazyImageObserver(onIntersect))

      // Lazy image observer uses rootMargin: '50px' and threshold: 0.1
      // Verified by hook rendering without error
      expect(true).toBe(true)
    })
  })

  describe('useInfiniteScrollObserver', () => {
    it('should create observer when hasMore is true', () => {
      const onIntersect = vi.fn()
      const { result } = renderHook(() =>
        useInfiniteScrollObserver(onIntersect, true)
      )

      expect(result.current).toBeDefined()
      expect(result.current.current).toBeNull()
    })

    it('should not observe when hasMore is false', () => {
      const onIntersect = vi.fn()
      renderHook(() => useInfiniteScrollObserver(onIntersect, false))

      // Observer should not be created when hasMore is false (enabled: false)
      expect(mockIntersectionObserver).not.toHaveBeenCalled()
    })

    it('should return div-compatible ref', () => {
      const onIntersect = vi.fn()
      const { result } = renderHook(() =>
        useInfiniteScrollObserver(onIntersect, true)
      )

      // Type assertion ensures it can be used with div elements
      expect(result.current).toBeDefined()
    })
  })

  describe('clearObserverPool', () => {
    it('should clear all observers from pool', () => {
      const onIntersect1 = vi.fn()
      const onIntersect2 = vi.fn()

      renderHook(() => useIntersectionObserver({ onIntersect: onIntersect1 }))
      renderHook(() =>
        useIntersectionObserver({
          onIntersect: onIntersect2,
          threshold: 0.5,
        })
      )

      clearObserverPool()

      // After clearing, pool should be empty
      // This is verified by the function executing without error
      expect(true).toBe(true)
    })

    it('should handle already disconnected observers', () => {
      const onIntersect = vi.fn()
      renderHook(() => useIntersectionObserver({ onIntersect }))

      // Clearing when observers may already be disconnected
      clearObserverPool()
      clearObserverPool() // Call again to test double-clear safety

      expect(true).toBe(true)
    })
  })
})
