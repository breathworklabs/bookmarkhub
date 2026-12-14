export const pages = {
  '/': {
    title: 'BookmarkHub – Private Bookmark Manager for X (Twitter)',
    description:
      'Import and search your X (Twitter) bookmarks with BookmarkHub. Organize saved posts with tags, collections and filters, and keep your library on your device.',
  },
  '/help': {
    title: 'How to Import, Search and Organize X Bookmarks | BookmarkHub',
    description:
      'Learn how to import X bookmarks, create views, manage tags, filter saved posts and back up your BookmarkHub library.',
  },
  '/changelog': {
    title: 'BookmarkHub Changelog – New Features and Fixes',
    description:
      'Read the release notes for BookmarkHub and see what changed in bookmark imports, search, organization and local storage.',
  },
  '/upcoming-features': {
    title: 'Upcoming Features for X Bookmark Management | BookmarkHub',
    description:
      'Explore planned improvements to BookmarkHub and see which features for managing your X bookmarks are in development.',
  },
  '/privacy': {
    title: 'Privacy Policy – How BookmarkHub Handles Your Data',
    description:
      'Learn where BookmarkHub stores your bookmarks, what data it processes and how you can manage your information.',
  },
  '/cookies': {
    title: 'Cookie Policy – Cookies and Local Storage | BookmarkHub',
    description:
      'Find out how BookmarkHub uses browser storage, how it differs from cookies and how to manage stored data.',
  },
  '/terms': {
    title: 'Terms of Service for BookmarkHub',
    description:
      'Read the terms for using BookmarkHub, including your responsibilities, permitted uses and limitations of the service.',
  },
}

export function updateMetadata(doc: Document, path: string) {
  const page = Object.hasOwn(pages, path)
    ? pages[path as keyof typeof pages]
    : null
  const canonical = doc.querySelector('link[rel="canonical"]')
  const url = 'https://bookmarkhub.app' + path
  doc.title = page?.title ?? 'BookmarkHub'
  const values = {
    description: page?.description,
    'og:title': page?.title,
    'og:description': page?.description,
    'og:url': page && url,
    'twitter:title': page?.title,
    'twitter:description': page?.description,
    'twitter:url': page && url,
  }
  for (const [name, content] of Object.entries(values)) {
    const tag = doc.querySelector<HTMLMetaElement>(
      `meta[name="${name}"],meta[property="${name}"]`
    )
    if (tag) tag.content = content ?? ''
  }
  doc.getElementById('page-schema')?.remove()
  if (!page) {
    canonical?.remove()
    return
  }
  const link = canonical ?? doc.head.appendChild(doc.createElement('link'))
  link.setAttribute('rel', 'canonical')
  link.setAttribute('href', url)

  const schema = doc.createElement('script')
  schema.id = 'page-schema'
  schema.type = 'application/ld+json'
  schema.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    url,
    description: page.description,
    ...(path === '/'
      ? {
          '@type': 'WebApplication',
          name: 'BookmarkHub',
          applicationCategory: 'ProductivityApplication',
          operatingSystem: 'Web Browser',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          author: { '@type': 'Organization', name: 'BookmarkHub' },
          featureList: [
            'Local storage',
            'X/Twitter bookmark import',
            'Tags and filters',
            'Offline access',
          ],
        }
      : {
          '@type': 'WebPage',
          name: page.title,
        }),
  })
  doc.head.appendChild(schema)
}
