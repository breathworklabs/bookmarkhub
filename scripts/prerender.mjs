import { readFile, writeFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import { build } from 'vite'

await build({
  configFile: false,
  resolve: { alias: { '@': process.cwd() + '/src' } },
  esbuild: { jsx: 'automatic' },
  build: {
    ssr: 'src/publicPages.tsx',
    outDir: 'dist-ssr',
    copyPublicDir: false,
  },
})
const { render, pages, updateMetadata } =
  await import('../dist-ssr/publicPages.js')
const template = await readFile('dist/index.html', 'utf8')
for (const path of [...Object.keys(pages), '/app']) {
  const dom = new JSDOM(template)
  const doc = dom.window.document
  updateMetadata(doc, path)
  const body = path === '/app' ? '' : render(path)
  const html = dom
    .serialize()
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`)
  await writeFile('dist' + (path === '/' ? '/index' : path) + '.html', html)
  dom.window.close()
}
