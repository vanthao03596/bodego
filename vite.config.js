import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'

/**
 * The page starts with a small script that finds the words of the language (`src/main.tsx`). The browser
 * gets the app at the same time, not after it.
 */
const preloadApp = {
  name: 'preload-app',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle }) {
      if (!bundle) return []
      const files = new Set()
      const add = (file) => {
        if (files.has(file) || bundle[file].isEntry) return
        files.add(file)
        bundle[file].imports.forEach(add)
      }
      const app = Object.values(bundle).find((chunk) =>
        chunk.facadeModuleId?.endsWith('/src/app.tsx'),
      )
      add(app.fileName)
      return [...files].map((file) => ({
        tag: 'link',
        attrs: { rel: 'modulepreload', crossorigin: true, href: `/${file}` },
        injectTo: 'head',
      }))
    },
  },
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    react(),
    preloadApp,
  ],
  server: {
    port: 3000,
    // The API (see `api/`) has to look like the same origin: its session cookie
    // and its protection against requests from other sites depend on it.
    // '/pay' also covers '/payments'.
    proxy: Object.fromEntries(
      ['/v1', '/auth', '/images', '/pay'].map((path) => [path, 'http://localhost:8080']),
    ),
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    unstubGlobals: true,
    // `openApp` starts every test with fresh modules, so the files can share theirs.
    isolate: false,
    // The default leaves one core idle: half of the two that CI has.
    maxWorkers: '100%',
    // Only a test that is stuck takes this long. On a busy machine 5 seconds failed good ones.
    testTimeout: 30_000,
  },
})
