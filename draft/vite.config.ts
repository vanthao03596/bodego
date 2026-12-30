import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

/** One file with everything in it. */
const inline: Plugin = {
  name: 'inline',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const files = Object.values(bundle)
    const page = files.find((file) => file.fileName === 'index.html')
    if (page?.type !== 'asset') return
    let html = String(page.source)
    for (const file of files) {
      if (file === page) continue
      const body = file.type === 'chunk' ? file.code : String(file.source)
      if (file.type === 'chunk') {
        html = html.replace(/<script type="module"[^>]*><\/script>\s*/, '')
        html = html.replace(
          '</body>',
          () =>
            `<script type="module">${body.replaceAll('</script', '<\\/script')}</script>\n  </body>`,
        )
      } else html = html.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${body}</style>`)
      delete bundle[file.fileName]
    }
    page.source = html
  },
}

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [tailwindcss(), react(), inline],
  build: {
    outDir: '/tmp/media-draft',
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
