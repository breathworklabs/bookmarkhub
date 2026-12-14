import { Box, HStack, Separator, Wrap } from '@chakra-ui/react'
import { LuHeart, LuMessageCircle, LuRepeat2 } from 'react-icons/lu'
import BookmarkActions from './BookmarkActions'
import { memo, useCallback } from 'react'
import { type Bookmark } from '@/types/bookmark'
import { useBookmarkStore } from '@/store/bookmarkStore'
import TagChip from '@/components/tags/TagChip'

interface BookmarkFooterProps {
  bookmark: Bookmark
  isInBulkMode: boolean
}

const BookmarkFooter = memo(
  ({ bookmark, isInBulkMode }: BookmarkFooterProps) => {
    const selectedTags = useBookmarkStore((state) => state.selectedTags)
    const addTag = useBookmarkStore((state) => state.addTag)

    const formatCount = (count: number | string): string => {
      const num = typeof count === 'string' ? parseInt(count, 10) : count
      if (isNaN(num)) return '0'

      if (num < 1000) return num.toString()
      if (num < 10000) {
        // 1.1k, 1.2k, etc.
        const formatted = (num / 1000).toFixed(1)
        return formatted.endsWith('.0')
          ? `${Math.floor(num / 1000)}K`
          : `${formatted}K`
      }
      // 10k, 100k, etc.
      return `${Math.floor(num / 1000)}K`
    }

    const getMetrics = () => {
      if (bookmark.metadata && 'engagement' in bookmark.metadata) {
        const engagement = bookmark.metadata.engagement
        if (
          engagement &&
          typeof engagement === 'object' &&
          engagement !== null
        ) {
          return {
            likes: formatCount(
              (
                engagement as {
                  likes?: number
                  retweets?: number
                  replies?: number
                }
              ).likes || 0
            ),
            retweets: formatCount(
              (
                engagement as {
                  likes?: number
                  retweets?: number
                  replies?: number
                }
              ).retweets || 0
            ),
            replies: formatCount(
              (
                engagement as {
                  likes?: number
                  retweets?: number
                  replies?: number
                }
              ).replies || 0
            ),
          }
        }
      }

      return { likes: '0', retweets: '0', replies: '0' }
    }

    const getTags = (): string[] => {
      const tags = bookmark.tags || []
      return Array.isArray(tags)
        ? tags.filter((tag) => typeof tag === 'string')
        : []
    }

    // Handle tag click for filtering
    const handleTagClick = useCallback(
      (tag: string) => {
        // Don't filter if in bulk mode
        if (isInBulkMode) return

        // Toggle tag selection
        if (selectedTags.includes(tag)) {
          // If tag is already selected, remove it (handled by filter logic)
          return
        } else {
          // Add tag to filters
          addTag(tag)
        }
      },
      [isInBulkMode, selectedTags, addTag]
    )

    const tags = getTags()
    const metrics = getMetrics()
    const muted = {
      opacity: 'var(--footer-opacity, 0.45)',
      transition: 'opacity 150ms ease',
    }

    return (
      <Box
        mt="auto"
        pt={4}
        css={{ '&:hover, &:focus-within': { '--footer-opacity': 1 } }}
      >
        <Separator borderColor="var(--color-border)" mb={3} css={muted} />
        {tags.length > 0 && (
          <Wrap gap="10px" mb="10px" css={muted}>
            {tags.map((tag) => (
              <TagChip
                key={tag}
                tag={tag}
                isActive={selectedTags.includes(tag)}
                variant="inline"
                onClick={!isInBulkMode ? handleTagClick : undefined}
              />
            ))}
          </Wrap>
        )}
        <HStack gap={1} flexWrap="wrap">
          <HStack
            gap={1}
            fontSize="xs"
            color="var(--color-text-tertiary)"
            css={muted}
          >
            {(
              [
                [LuHeart, metrics.likes],
                [LuRepeat2, metrics.retweets],
                [LuMessageCircle, metrics.replies],
              ] as const
            ).map(([Icon, count], index) => (
              <HStack
                key={index}
                gap={1}
                cursor={isInBulkMode ? 'default' : 'pointer'}
                onClick={(event) => {
                  if (isInBulkMode) {
                    event.preventDefault()
                    event.stopPropagation()
                  }
                }}
              >
                <Icon size={14} />
                {count}
              </HStack>
            ))}
          </HStack>
          <BookmarkActions bookmark={bookmark} isInBulkMode={isInBulkMode} />
        </HStack>
      </Box>
    )
  }
)

BookmarkFooter.displayName = 'BookmarkFooter'

export default BookmarkFooter
