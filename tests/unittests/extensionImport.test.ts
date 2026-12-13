import { it, expect } from 'vitest'
import { mergeExtensionRows } from '../../src/lib/extensionImport'
import { mockBookmarks } from '../../src/data/mockBookmarks'

const old = { ...mockBookmarks[0], id: 42, tags: ['mine'], is_starred: true }
const incoming = {
  ...old,
  id: 9,
  title: 'Updated',
  tags: ['new'],
  is_starred: false,
}

it('skips repeated URLs in the same batch and adds configured tags once', () => {
  const result = mergeExtensionRows([], [incoming, incoming], {
    importDuplicates: 'skip',
    defaultTags: ['new', 'X'],
  })
  expect(result).toMatchObject({
    skipped: 1,
    added: 1,
    rows: [{ tags: ['new', 'X'] }],
  })
})
it('replaces the post without breaking views, stars or personal tags', () => {
  const result = mergeExtensionRows([old], [incoming], {
    importDuplicates: 'replace',
    defaultTags: [],
  })
  expect(result).toMatchObject({
    replaced: 1,
    rows: [
      { id: 42, title: 'Updated', is_starred: true, tags: ['mine', 'new'] },
    ],
  })
})
it('keeps both copies with distinct ids when requested', () => {
  const result = mergeExtensionRows([old], [incoming], {
    importDuplicates: 'keep-both',
    defaultTags: [],
  })
  expect(result.rows.map((row) => row.id)).toEqual([42, 43])
})
