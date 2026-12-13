import SystemHealth from './components/SystemHealth'
import ExtensionImport from './components/ExtensionImport'
import {
  ChakraProvider,
  Box,
  Spinner,
  Text,
  VStack,
  Heading,
  Button,
} from '@chakra-ui/react'
import { BrowserRouter, Routes, Route, useNavigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { useEffect, useState, type ReactNode } from 'react'
import XBookmarkManager from './components/XBookmarkManager'
import OnboardingScreen from './components/OnboardingScreen'
import SplashPage from './components/SplashPage'
import SettingsPage from './components/SettingsPage'
import TrashView from './components/TrashView'
import SharedView from './components/SharedView'
import TermsOfService from './components/legal/TermsOfService'
import PrivacyPolicy from './components/legal/PrivacyPolicy'
import CookiePolicy from './components/legal/CookiePolicy'
import HelpPage from './pages/HelpPage'
import UpcomingFeaturesPage from './pages/UpcomingFeaturesPage'
import SharedViewPage from './pages/SharedViewPage'
import ChangelogPage from './pages/ChangelogPage'
import { useInitializeApp } from './hooks/useInitializeApp'
import { ModalProvider } from './components/modals/ModalProvider'
import { ErrorBoundary } from './components/ErrorBoundary'
import * as Sentry from '@sentry/react'
import { ThemeProvider } from './contexts/ThemeContext'
import { useSettingsStore } from './store/settingsStore'
import { chakraTheme } from './styles/chakraTheme'
import { useBookmarkStore } from './store/bookmarkStore'
import { localStorageService } from './lib/localStorage'

declare global {
  interface Window {
    __store: typeof useBookmarkStore
  }
}

if (import.meta.env.DEV) {
  window.__store = useBookmarkStore
}

// Wrap Router with Sentry for better error tracking
const SentryRoutes = Sentry.withSentryRouting(Routes)

function StorageRecoveryGate({ children }: { children: ReactNode }) {
  const [rawStorage] = useState(() => localStorageService.getCorruptedStorage())

  if (rawStorage === null) return children

  const downloadRecoveryCopy = () => {
    const blob = new Blob([rawStorage], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `bookmarkhub-recovery-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const clearAndRestart = async () => {
    if (
      !window.confirm(
        'Clear unreadable data and all local backups? Download a recovery copy first if you may need it.'
      )
    ) {
      return
    }
    await localStorageService.clearAllData()
    window.location.reload()
  }

  return (
    <Box
      minH="100vh"
      display="flex"
      alignItems="center"
      justifyContent="center"
      p={6}
      bg="var(--color-bg-primary)"
    >
      <VStack gap={5} maxW="520px" maxH="90vh" overflowY="auto" textAlign="center">
        <Heading size="lg" color="var(--color-error)">
          Bookmark data needs recovery
        </Heading>
        <Text color="var(--color-text-primary)">
          BookmarkHub cannot read its saved data. It has been preserved, and
          syncing is paused until you recover it or choose to start fresh.
        </Text>
        <SystemHealth />
        <Button onClick={downloadRecoveryCopy} colorPalette="blue">
          Download recovery copy
        </Button>
        <Button onClick={clearAndRestart} variant="outline" colorPalette="red">
          Clear unreadable data and restart
        </Button>
      </VStack>
    </Box>
  )
}

function App() {
  return (
    <ChakraProvider value={chakraTheme}>
      <ThemeProvider>
        <BrowserRouter>
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 3000,
              style: {
                background: 'var(--color-bg-tertiary)',
                color: 'var(--color-text-primary)',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                padding: '20px',
                fontSize: '14px',
                fontWeight: '500',
                boxShadow: '0 8px 24px var(--color-card-shadow)',
                backdropFilter: 'blur(10px)',
                minWidth: '300px',
              },
            }}
            containerStyle={{
              top: '20px',
              right: '20px',
            }}
          />
          <ErrorBoundary context="App">
            <ModalProvider>
              <StorageRecoveryGate>
                <SentryRoutes>
                  <Route path="/" element={<AppContent />} />
                  <Route path="/welcome" element={<SplashPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/trash" element={<TrashView />} />
                  <Route path="/shared" element={<SharedView />} />
                  <Route path="/help" element={<HelpPage />} />
                  <Route
                    path="/upcoming-features"
                    element={<UpcomingFeaturesPage />}
                  />
                  <Route path="/changelog" element={<ChangelogPage />} />
                  <Route path="/s/:shareId" element={<SharedViewPage />} />
                  <Route path="/terms" element={<TermsOfService />} />
                  <Route path="/privacy" element={<PrivacyPolicy />} />
                  <Route path="/cookies" element={<CookiePolicy />} />
                </SentryRoutes>
              </StorageRecoveryGate>
            </ModalProvider>
          </ErrorBoundary>
        </BrowserRouter>
      </ThemeProvider>
    </ChakraProvider>
  )
}

function AppContent() {
  const importing = new URLSearchParams(window.location.search).get('import') === 'twitter'
  const { isLoading, error, hasExistingBookmarks } = useInitializeApp()
  const navigate = useNavigate()
  const hasSeenSplash = useSettingsStore((state) => state.hasSeenSplash)
  const setHasSeenSplash = useSettingsStore((state) => state.setHasSeenSplash)

  // One-time migration: move hasSeenSplash from old localStorage to consolidated storage
  useEffect(() => {
    try {
      const oldHasSeenSplash = localStorage.getItem('hasSeenSplash')
      if (oldHasSeenSplash === 'true' && !hasSeenSplash) {
        setHasSeenSplash(true)
        localStorage.removeItem('hasSeenSplash')
      }
    } catch {
      // Migration is optional - skip if storage is unavailable
    }
  }, [hasSeenSplash, setHasSeenSplash])

  // Check if user has seen splash page on first visit (only if they have NO bookmarks)
  useEffect(() => {
    if (!error && !importing && !hasSeenSplash && hasExistingBookmarks === false && !isLoading) {
      navigate('/welcome')
    }
  }, [error, importing, hasSeenSplash, hasExistingBookmarks, isLoading, navigate])

  if (importing) return <ExtensionImport />

  // Still checking localStorage - show minimal loading
  if (hasExistingBookmarks === null) {
    return (
      <Box
        h="100vh"
        w="100vw"
        display="flex"
        alignItems="center"
        justifyContent="center"
        bg="var(--color-bg-primary)"
      >
        <Spinner size="lg" style={{ color: 'var(--color-blue)' }} />
      </Box>
    )
  }

  // Loading existing bookmarks
  if (isLoading) {
    return (
      <Box
        h="100vh"
        w="100vw"
        display="flex"
        alignItems="center"
        justifyContent="center"
        bg="var(--color-bg-primary)"
      >
        <VStack gap={4}>
          <Spinner size="lg" color="var(--color-blue)" />
          <Text color="var(--color-text-primary)" fontSize="sm">
            Loading your bookmarks...
          </Text>
        </VStack>
      </Box>
    )
  }

  // Error state
  if (error) {
    return (
      <Box
        h="100vh"
        w="100vw"
        display="flex"
        alignItems="center"
        justifyContent="center"
        bg="var(--color-bg-primary)"
      >
        <VStack gap={4} maxW="440px" maxH="95vh" overflowY="auto" textAlign="center">
          <Text color="var(--color-error)" fontSize="lg" fontWeight="600">
            Initialization Error
          </Text>
          <Text color="var(--color-text-tertiary)" fontSize="sm">
            {error}
          </Text>
          <Text color="var(--color-text-tertiary)" fontSize="xs">
            Check your library or restore a backup below.
          </Text>
          <SystemHealth />
        </VStack>
      </Box>
    )
  }

  // No existing bookmarks - show onboarding/import screen
  if (hasExistingBookmarks === false) {
    return <OnboardingScreen />
  }

  // Has existing bookmarks - show main app
  return <XBookmarkManager />
}

export default App
