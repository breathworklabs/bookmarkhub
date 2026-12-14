import { ChakraProvider } from '@chakra-ui/react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { chakraTheme } from './styles/chakraTheme'
import { ThemeProvider } from './contexts/ThemeContext'
import { ModalProvider } from './components/modals/ModalProvider'
import SplashPage from './components/SplashPage'
import HelpPage from './pages/HelpPage'
import ChangelogPage from './pages/ChangelogPage'
import UpcomingFeaturesPage from './pages/UpcomingFeaturesPage'
import PrivacyPolicy from './components/legal/PrivacyPolicy'
import CookiePolicy from './components/legal/CookiePolicy'
import TermsOfService from './components/legal/TermsOfService'
import { pages, updateMetadata } from './seo'

const components = {
  '/': SplashPage,
  '/help': HelpPage,
  '/changelog': ChangelogPage,
  '/upcoming-features': UpcomingFeaturesPage,
  '/privacy': PrivacyPolicy,
  '/cookies': CookiePolicy,
  '/terms': TermsOfService,
}

export { pages, updateMetadata }

export function render(path: keyof typeof pages) {
  const Page = components[path]
  return renderToString(
    <ChakraProvider value={chakraTheme}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[path]}>
          <ModalProvider>
            <Page />
          </ModalProvider>
        </MemoryRouter>
      </ThemeProvider>
    </ChakraProvider>
  )
}
