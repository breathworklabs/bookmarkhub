import { validateImportData } from './dataValidation'

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const data = JSON.parse(await file.text())
    if (Array.isArray(data?.bookmarks) && !data.bookmarks[0]?.username) {
      const validation = validateImportData(data)
      if (!validation.valid)
        throw new Error('Invalid backup. ' + validation.errors.join(', '))
    }
    self.postMessage({ data })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Invalid JSON',
    })
  }
}
