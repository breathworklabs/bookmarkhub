type Imported = Record<string, unknown>
const files = new WeakMap<File, Promise<Imported>>()
// The picker and store inspect the same File. Parse it once, off the UI thread for large files.
export function readImportFile(file: File): Promise<Imported> {
  const existing = files.get(file)
  if (existing) return existing
  const parsed =
    file.size >= 512000 && typeof Worker !== 'undefined'
      ? new Promise<Imported>((resolve, reject) => {
          const worker = new Worker(
            new URL('./parseImport.worker.ts', import.meta.url),
            { type: 'module' }
          )
          worker.onmessage = ({ data }) => {
            worker.terminate()
            if (data.error) reject(new Error(data.error))
            else resolve(data.data)
          }
          worker.onerror = () => {
            worker.terminate()
            reject(new Error('Unable to read the import file.'))
          }
          worker.postMessage(file)
        })
      : file.text().then((text) => JSON.parse(text))
  files.set(file, parsed)
  return parsed
}
