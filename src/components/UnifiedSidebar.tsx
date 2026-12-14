import {
  Box,
  VStack,
  HStack,
  Text,
  Separator,
  Button,
  Image,
} from '@chakra-ui/react'
import { APP_NAME } from '@/constants/app'
import { LATEST_CHANGELOG_VERSION } from '@/data/changelog'
import {
  LuBookmark,
  LuExternalLink,
  LuSettings,
  LuTrash2,
  LuLayoutGrid,
  LuLayoutList,
  LuPanelLeftClose,
  LuPanelLeftOpen,
  LuMessageSquare,
  LuSparkles,
  LuScrollText,
  LuStar,
  LuClock,
  LuFolderPlus,
} from 'react-icons/lu'
import { useMemo, useCallback, memo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useBookmarkStore } from '@/store/bookmarkStore'
import { useSettingsStore } from '@/store/settingsStore'
import { useViewStore } from '@/store/viewStore'
import { SYSTEM_VIEWS } from '@/types/views'
import { useIsMobile } from '@/hooks/useMobile'
import ViewsTree from './views/ViewsTree'
import SuggestedViews from './views/SuggestedViews'
import { FeedbackMenu } from './FeedbackMenu'
import { useNavigateWithCleanup } from '@/hooks/useNavigateWithCleanup'
import { componentStyles } from '@/styles/components'
import { useModal } from './modals/ModalProvider'
import logoImage from '@/assets/logo_v2 1.png'

// Optimized selector for bookmark data
const useBookmarkCounts = () => {
  const bookmarks = useBookmarkStore((state) => state.bookmarks)

  return useMemo(() => {
    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 7)

    return {
      total: bookmarks.filter((b) => !b.is_deleted).length,
      starred: bookmarks.filter((b) => b.is_starred && !b.is_deleted).length,
      archived: bookmarks.filter((b) => b.is_archived && !b.is_deleted).length,
      shared: bookmarks.filter((b) => b.is_shared && !b.is_deleted).length,
      deleted: bookmarks.filter((b) => b.is_deleted).length,
      recent: bookmarks.filter((b) => {
        const date = new Date(b.created_at)
        return date >= weekAgo && !b.is_deleted
      }).length,
    }
  }, [bookmarks])
}

interface UnifiedSidebarProps {
  onItemClick?: () => void // Optional callback for mobile drawer close
}

const UnifiedSidebar = memo<UnifiedSidebarProps>(({ onItemClick }) => {
  const navigateWithCleanup = useNavigateWithCleanup()
  const location = useLocation()
  const activeSidebarItem = useBookmarkStore((state) => state.activeSidebarItem)
  const viewMode = useSettingsStore((state) => state.display.viewMode)
  const setViewMode = useSettingsStore((state) => state.setViewMode)
  const isSidebarCollapsed = useSettingsStore(
    (state) => !onItemClick && state.display.isSidebarCollapsed
  )
  const lastSeenChangelogVersion = useSettingsStore(
    (state) => state.lastSeenChangelogVersion
  )
  const hasUnseenChangelog =
    lastSeenChangelogVersion === null ||
    lastSeenChangelogVersion < LATEST_CHANGELOG_VERSION
  // Don't select the function from state - call it directly from getState()
  const toggleSidebarCollapsed = () =>
    useSettingsStore.getState().toggleSidebarCollapsed()
  const bookmarkCounts = useBookmarkCounts()
  const isMobile = useIsMobile()

  const activeViewId = useViewStore((state) => state.activeViewId)
  const createView = useViewStore((state) => state.createView)
  const { showCreateCollection } = useModal()

  const [isFeedbackMenuOpen, setIsFeedbackMenuOpen] = useState(false)

  const handleCreateView = useCallback(() => {
    showCreateCollection({
      onCreate: (viewData) => {
        createView(viewData)
      },
    })
  }, [showCreateCollection, createView])

  // create handler inline where used; remove unused local

  const isActive = useCallback(
    (label: string) => {
      if (location.pathname === '/upcoming-features')
        return label === 'Upcoming Features'
      if (location.pathname === '/trash') {
        return label === 'Trash'
      }
      if (location.pathname === '/shared') {
        return label === 'Shared'
      }
      if (
        location.pathname === '/settings' ||
        location.pathname === '/privacy' ||
        location.pathname === '/terms' ||
        location.pathname === '/cookies'
      ) {
        return label === 'Settings'
      }
      // Otherwise use the store's activeSidebarItem
      return activeSidebarItem === label
    },
    [activeSidebarItem, location.pathname]
  )

  const NavItem = ({
    icon,
    label,
    badge,
    badgeBg,
    onClick,
    active,
    iconOnly = isSidebarCollapsed,
    ...rest
  }: {
    icon: React.ReactNode
    label: string
    badge?: number | string
    badgeBg?: string
    onClick: () => void
    active: boolean
    iconOnly?: boolean
  }) => (
    <HStack
      as="button"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      title={iconOnly ? (badge ? `${label} (${badge})` : label) : undefined}
      w={iconOnly ? '40px' : 'full'}
      h={iconOnly ? '42px' : '38px'}
      flexShrink={0}
      border="none"
      py={0}
      px={iconOnly ? 0 : 2}
      gap={2}
      fontSize="13px"
      fontWeight={active ? 600 : 500}
      borderRadius="8px"
      cursor="pointer"
      position="relative"
      justify={iconOnly ? 'center' : 'flex-start'}
      bg={active ? 'var(--sidebar-active)' : 'transparent'}
      color={
        active ? 'var(--sidebar-highlight)' : 'var(--color-text-secondary)'
      }
      _hover={{
        bg: active ? 'var(--sidebar-active)' : 'var(--color-bg-hover)',
        color: 'var(--color-text-primary)',
      }}
      _focusVisible={{
        outline: '2px solid var(--color-link)',
        outlineOffset: '-2px',
      }}
      onClick={onClick}
      {...rest}
    >
      {icon}
      {!iconOnly && (
        <Text flex={1} textAlign="left">
          {label}
        </Text>
      )}
      {!iconOnly && badge !== undefined && (
        <Text fontSize="12px" fontVariantNumeric="tabular-nums">
          {badge.toLocaleString()}
        </Text>
      )}
      {iconOnly && !!badge && (
        <Box
          position="absolute"
          top="5px"
          right="5px"
          boxSize="6px"
          borderRadius="full"
          bg={badgeBg || 'var(--color-link)'}
        />
      )}
    </HStack>
  )

  const primary = (
    <VStack alignItems="stretch" gap={0.5} flexShrink={0}>
      <NavItem
        icon={<LuBookmark size={18} />}
        label="All Bookmarks"
        badge={bookmarkCounts.total}
        onClick={() => {
          useViewStore.getState().setActiveView(SYSTEM_VIEWS.ALL)
          if (location.pathname !== '/') navigateWithCleanup('/', onItemClick)
          else onItemClick?.()
        }}
        active={isActive('All Bookmarks') && activeViewId === SYSTEM_VIEWS.ALL}
      />
      <NavItem
        icon={<LuStar size={18} />}
        label="Starred"
        badge={bookmarkCounts.starred}
        onClick={() => {
          useViewStore.getState().setActiveView(SYSTEM_VIEWS.STARRED)
          if (location.pathname !== '/') navigateWithCleanup('/', onItemClick)
          else onItemClick?.()
        }}
        active={
          location.pathname === '/' && activeViewId === SYSTEM_VIEWS.STARRED
        }
      />
      <NavItem
        icon={<LuClock size={18} />}
        label="Recent"
        badge={bookmarkCounts.recent}
        onClick={() => {
          useViewStore.getState().setActiveView(SYSTEM_VIEWS.RECENT)
          if (location.pathname !== '/') navigateWithCleanup('/', onItemClick)
          else onItemClick?.()
        }}
        active={
          location.pathname === '/' && activeViewId === SYSTEM_VIEWS.RECENT
        }
      />
    </VStack>
  )
  const secondary = (
    <VStack
      gap={0.5}
      alignItems={isSidebarCollapsed ? 'center' : 'stretch'}
      flexShrink={0}
    >
      <Separator borderColor="var(--color-border)" />
      <NavItem
        icon={<LuExternalLink size={18} />}
        label="Shared"
        badge={bookmarkCounts.shared > 0 ? bookmarkCounts.shared : undefined}
        onClick={() => navigateWithCleanup('/shared', onItemClick)}
        active={isActive('Shared')}
      />

      <NavItem
        icon={<LuTrash2 size={18} />}
        label="Trash"
        badge={bookmarkCounts.deleted > 0 ? bookmarkCounts.deleted : undefined}
        onClick={() => navigateWithCleanup('/trash', onItemClick)}
        active={isActive('Trash')}
      />

      {/* View Mode Toggle - Mobile Only */}
      {isMobile && !isSidebarCollapsed && (
        <VStack
          alignItems="stretch"
          borderTopWidth="1px"
          style={{ borderColor: 'var(--color-border)' }}
          pt={4}
          pb={2}
          gap={2}
        >
          <Text
            fontSize="11px"
            fontWeight="600"
            textTransform="uppercase"
            letterSpacing="0.5px"
            style={{ color: 'var(--color-text-tertiary)' }}
            px={3}
          >
            View Mode
          </Text>
          <HStack
            gap={2}
            bg="var(--color-bg-secondary)"
            borderRadius="8px"
            p="2px"
          >
            <Button
              size="sm"
              flex={1}
              px={3}
              py={2}
              borderRadius="6px"
              fontSize="12px"
              fontWeight="500"
              style={{
                background:
                  viewMode === 'grid'
                    ? 'var(--color-bg-tertiary)'
                    : 'transparent',
                color:
                  viewMode === 'grid'
                    ? 'var(--color-text-primary)'
                    : 'var(--color-text-tertiary)',
                border: 'none',
              }}
              _hover={{
                bg:
                  viewMode === 'grid'
                    ? 'var(--color-bg-tertiary)'
                    : 'var(--color-bg-hover)',
                color: 'var(--color-text-primary)',
              }}
              onClick={() => setViewMode('grid')}
              gap={2}
            >
              <LuLayoutGrid size={14} />
              Grid
            </Button>
            <Button
              size="sm"
              flex={1}
              px={3}
              py={2}
              borderRadius="6px"
              fontSize="12px"
              fontWeight="500"
              style={{
                background:
                  viewMode === 'list'
                    ? 'var(--color-bg-tertiary)'
                    : 'transparent',
                color:
                  viewMode === 'list'
                    ? 'var(--color-text-primary)'
                    : 'var(--color-text-tertiary)',
                border: 'none',
              }}
              _hover={{
                bg:
                  viewMode === 'list'
                    ? 'var(--color-bg-tertiary)'
                    : 'var(--color-bg-hover)',
                color: 'var(--color-text-primary)',
              }}
              onClick={() => setViewMode('list')}
              gap={2}
            >
              <LuLayoutList size={14} />
              List
            </Button>
          </HStack>
        </VStack>
      )}
    </VStack>
  )

  return (
    <HStack
      {...componentStyles.container.sidebar}
      w={onItemClick ? 'full' : isSidebarCollapsed ? '60px' : '280px'}
      h="full"
      align="stretch"
      gap={0}
      px={0}
      py={0}
      transition="width 0.2s ease"
      overflow="hidden"
      data-tour="collections-sidebar"
      data-collapsed={isSidebarCollapsed ? 'true' : 'false'}
    >
      <VStack
        bg="var(--sidebar-rail)"
        borderRightWidth={isSidebarCollapsed ? 0 : '1px'}
        borderColor="var(--color-border)"
        w={isSidebarCollapsed ? 'full' : '54px'}
        py={3}
        flexShrink={0}
        overflowY="auto"
        gap={1}
      >
        <Box
          as="button"
          p={0}
          bg="transparent"
          border="none"
          h="50px"
          flexShrink={0}
          cursor="pointer"
          onClick={() => navigateWithCleanup('/', onItemClick)}
        >
          <Image src={logoImage} alt={APP_NAME} w="32px" objectFit="contain" />
        </Box>
        {isSidebarCollapsed && primary}
        <Box flex={1} />
        {isSidebarCollapsed && secondary}
        <NavItem
          iconOnly
          icon={<LuMessageSquare size={18} />}
          label="Feedback"
          onClick={() => {
            setIsFeedbackMenuOpen(true)
            onItemClick?.()
          }}
          active={false}
        />

        <NavItem
          iconOnly
          icon={<LuSparkles size={18} />}
          label="Upcoming Features"
          onClick={() => navigateWithCleanup('/upcoming-features', onItemClick)}
          active={isActive('Upcoming Features')}
        />

        <NavItem
          iconOnly
          icon={<LuScrollText size={18} />}
          label="What's New"
          badge={hasUnseenChangelog ? 'New' : undefined}
          badgeBg={hasUnseenChangelog ? 'var(--color-error)' : undefined}
          active={false}
          onClick={() => {
            useSettingsStore.getState().setShowWhatsNewModal(true)
            onItemClick?.()
          }}
        />

        <NavItem
          iconOnly
          icon={<LuSettings size={18} />}
          label="Settings"
          onClick={() => navigateWithCleanup('/settings', onItemClick)}
          active={isActive('Settings')}
          data-tour="settings-button"
        />

        {!isMobile && !onItemClick && (
          <NavItem
            iconOnly
            label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            icon={
              isSidebarCollapsed ? (
                <LuPanelLeftOpen size={18} />
              ) : (
                <LuPanelLeftClose size={18} />
              )
            }
            active={false}
            onClick={toggleSidebarCollapsed}
            data-tour="sidebar-toggle"
          />
        )}
      </VStack>
      {!isSidebarCollapsed && (
        <VStack
          flex={1}
          minW={0}
          alignItems="stretch"
          gap={2}
          py={3}
          px={2}
          overflowY="auto"
        >
          <Box
            as="button"
            p={0}
            bg="transparent"
            border="none"
            h="50px"
            flexShrink={0}
            textAlign="left"
            px={2}
            fontWeight="bold"
            fontSize="16px"
            color="var(--color-text-primary)"
            cursor="pointer"
            onClick={() => navigateWithCleanup('/', onItemClick)}
          >
            {APP_NAME}
          </Box>
          {primary}
          <VStack alignItems="stretch" gap={0} flex={1} minH="135px">
            <Box
              borderTopWidth="1px"
              style={{ borderColor: 'var(--color-border)' }}
              mb={2}
            >
              <HStack px={2} py={2} justify="space-between" align="center">
                <Text
                  fontWeight="600"
                  fontSize="11px"
                  letterSpacing="0.8px"
                  textTransform="uppercase"
                  style={{ color: 'var(--color-text-tertiary)' }}
                >
                  Views
                </Text>
                <Box
                  as="button"
                  color="var(--color-text-tertiary)"
                  _hover={{
                    color: 'var(--color-text-primary)',
                    bg: 'var(--color-bg-hover)',
                  }}
                  onClick={handleCreateView}
                  p={1}
                  borderRadius="md"
                  cursor="pointer"
                  title="Create view"
                >
                  <LuFolderPlus size={14} />
                </Box>
              </HStack>
            </Box>

            <Box
              flex={1}
              minH="90px"
              overflowY="auto"
              css={{ scrollbarWidth: 'thin' }}
            >
              <ViewsTree />
              <SuggestedViews />
            </Box>
          </VStack>

          {secondary}
        </VStack>
      )}
      <FeedbackMenu
        isOpen={isFeedbackMenuOpen}
        onClose={() => setIsFeedbackMenuOpen(false)}
      />
    </HStack>
  )
})

UnifiedSidebar.displayName = 'UnifiedSidebar'

export default UnifiedSidebar
