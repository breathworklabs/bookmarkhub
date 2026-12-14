import { useEffect, useRef } from 'react'

const observers = new Set<IntersectionObserver>()

interface UseIntersectionObserverOptions {
  root?: Element | null
  rootMargin?: string
  threshold?: number | number[]
  onIntersect: (entry: IntersectionObserverEntry) => void
  enabled?: boolean
}

export const useIntersectionObserver = ({
  root = null,
  rootMargin = '0px',
  threshold = 0,
  onIntersect,
  enabled = true,
}: UseIntersectionObserverOptions) => {
  const elementRef = useRef<HTMLElement | null>(null)
  const callbackRef = useRef(onIntersect)

  // Update callback ref when onIntersect changes
  callbackRef.current = onIntersect

  useEffect(() => {
    const element = elementRef.current
    if (!enabled || !element) return

    // Each subscription owns its callback and its lifetime, even with identical options.
    const observer = new IntersectionObserver(
      (entries) => {
        if (!observers.has(observer)) return
        for (const entry of entries) {
          if (entry.target === element) {
            callbackRef.current(entry)
          }
        }
      },
      { root, rootMargin, threshold }
    )
    observers.add(observer)
    observer.observe(element)
    return () => {
      observers.delete(observer)
      observer.disconnect()
    }
  }, [root, rootMargin, threshold, enabled])

  return elementRef
}

// Hook specifically for lazy loading images
export const useLazyImageObserver = (onIntersect: () => void) => {
  return useIntersectionObserver({
    rootMargin: '50px',
    threshold: 0.1,
    onIntersect: (entry) => {
      if (entry.isIntersecting) {
        onIntersect()
      }
    },
  })
}

// Hook specifically for infinite scroll
export const useInfiniteScrollObserver = (
  onIntersect: () => void,
  hasMore: boolean
) => {
  const ref = useIntersectionObserver({
    rootMargin: '100px',
    threshold: 0.1,
    onIntersect: (entry) => {
      if (entry.isIntersecting && hasMore) {
        onIntersect()
      }
    },
    enabled: hasMore,
  })

  // Type assertion for div compatibility
  return ref as React.RefObject<HTMLDivElement>
}

// Cleanup function to manually clear the observer pool (useful for testing)
export const clearObserverPool = () => {
  for (const observer of observers) {
    try {
      observer.disconnect()
    } catch {
      // Observer already disconnected
    }
  }
  observers.clear()
}
