import { readFile } from 'node:fs/promises'
import { sites } from '@openai/sites-vite-plugin'
import { defineConfig } from 'vite'

const virtualId = '\0tradegrid-built-assets'
const embeddedAssets = () => ({
  name: 'tradegrid-built-assets',
  resolveId(id) { if (id === 'virtual:tradegrid-built-assets') return virtualId },
  async load(id) {
    if (id !== virtualId) return null
    let html = await readFile('dist/index.html', 'utf8')
    const cssPaths = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"[^>]*>/g)].map(match => match[1])
    const scriptPath = html.match(/<script[^>]+src="([^"]+\.js)"[^>]*><\/script>/)?.[1]
    for (const cssPath of cssPaths) {
      const css = await readFile(`dist${cssPath}`, 'utf8')
      html = html.replace(new RegExp(`<link[^>]+href="${cssPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`), () => `<style>${css}</style>`)
    }
    if (scriptPath) {
      const js = (await readFile(`dist${scriptPath}`, 'utf8')).replaceAll('</script', '<\\/script')
      html = html.replace(/<script[^>]+src="[^"]+\.js"[^>]*><\/script>/, () => `<script type="module">${js}</script>`)
    }
    let ogImage = null
    try { ogImage = (await readFile('dist/og.png')).toString('base64') } catch {}
    const fontBase64=(await readFile('assets/fonts/NotoSans-Regular.ttf')).toString('base64')
    return `export const pageHtml=${JSON.stringify(html)};export const ogImage=${JSON.stringify(ogImage)};export const fontBase64=${JSON.stringify(fontBase64)}`
  },
})

export default defineConfig({
  ssr:{target:'webworker',noExternal:true},
  build: {
    ssr: true,
    copyPublicDir: false,
    outDir: 'dist/server',
    emptyOutDir: false,
    rollupOptions: {
      input: 'server/sites-worker.js',
      output: { entryFileNames: 'index.js' },
    },
  },
  plugins: [embeddedAssets(), sites()],
})
