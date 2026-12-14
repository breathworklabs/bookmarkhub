import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const bookmarks = Array.from({ length: 500 }, (_, i) => ({
      id: i + 1,
      user_id: 'local-user',
      title: 'Entry ' + i,
      content:
        'Entry ' +
        i +
        ' — ' +
        (i === 42 ? 'uniqueterm ' : '') +
        'Different heights. '.repeat(2 + (i % 17)),
      author: 'User ' + i,
      url: 'https://x.com/user/status/' + i,
      domain: 'x.com',
      source_platform: 'twitter',
      is_starred: false,
      is_archived: false,
      is_read: false,
      is_deleted: false,
      tags: ['design', 'topic' + (i % 30)],
      created_at: new Date(Date.now() - i * 3600000).toISOString(),
      updated_at: new Date().toISOString(),
    }))
    localStorage.setItem(
      'x-bookmark-manager-data',
      JSON.stringify({
        bookmarks,
        collections: [],
        bookmarkCollections: [],
        settings: {},
        metadata: { version: '2.0.0' },
        version: '2.0.0',
        extensionSettings: {
          hasSeenSplash: true,
          tour: { hasCompletedTour: true, tourDismissed: true },
          lastSeenChangelogVersion: '99.0.0',
        },
      })
    )
  })
  await page.goto(process.env.BOOKMARK_TEST_URL || 'http://localhost:5173/')
  await expect(page.getByTestId('bookmark-card').first()).toBeVisible()
})

for (const mode of ['Grid', 'List']) {
  test(`${mode} pagination survives a quick clear after a one-result search`, async ({
    page,
  }) => {
    if (mode === 'List')
      await page.getByTitle('List View', { exact: true }).click()
    const viewport = page.getByTestId('bookmark-viewport')
    const search = page.getByPlaceholder(
      'Search bookmarks, content, authors...'
    )
    await search.fill('uniqueterm')
    await expect(viewport).toHaveAttribute('data-loaded', '1')
    await search.clear()
    await expect(viewport).toHaveAttribute('data-loaded', '20')
    // Exercise the old delayed disconnect one second after the trigger was removed.
    await page.waitForTimeout(1100)
    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(viewport).toHaveAttribute('data-loaded', '40')
  })
}

test('only mounts nearby rows and keeps the reading position on resize', async ({
  page,
}) => {
  const viewport = page.getByTestId('bookmark-viewport')
  const cards = page.getByTestId('bookmark-card')
  for (let count = 40; count <= 220; count += 20) {
    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(viewport).toHaveAttribute('data-loaded', String(count))
  }
  await expect.poll(() => cards.count()).toBeLessThan(30)
  await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight / 2
  })
  const center = async () =>
    cards.evaluateAll((els) =>
      els.flatMap((el) => {
        const r = el.getBoundingClientRect()
        return r.top > 210 && r.top < 850
          ? [el.textContent?.match(/Entry \d+ —/)?.[0]]
          : []
      })
    )
  await expect.poll(center).not.toHaveLength(0)
  const [entry] = await center()
  expect(entry).toBeTruthy()
  await page.getByTitle('Collapse sidebar').click()
  await expect(page.locator('[data-tour="collections-sidebar"]')).toHaveCSS(
    'width',
    '60px'
  )
  await expect(
    page.getByText(entry!, { exact: false }).first()
  ).toBeInViewport()
  await page.getByTitle('List View', { exact: true }).click()
  await expect(cards).toHaveCount(0)
  await page.getByTitle('Grid View', { exact: true }).click()
  await expect(cards.first()).toBeVisible()
  await expect.poll(() => cards.count()).toBeLessThan(30)
  await viewport.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect(page.getByText('Entry 0 —', { exact: false })).toBeInViewport()
})

test('mobile grid reaches the last bookmark and retains starred state after recycling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const viewport = page.getByTestId('bookmark-viewport')
  const first = page
    .getByTestId('bookmark-card')
    .filter({ hasText: 'Entry 0 —' })
  await first.getByTitle('Star bookmark', { exact: true }).click()
  await expect(first.getByTitle('Unstar bookmark')).toBeVisible()
  for (let count = 40; count <= 500; count += 20) {
    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(viewport).toHaveAttribute('data-loaded', String(count))
  }
  await viewport.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect(page.getByText('Entry 499 —', { exact: false })).toBeInViewport()
  await expect(first).toHaveCount(0)
  await viewport.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect(first.getByTitle('Unstar bookmark')).toBeVisible()
})
