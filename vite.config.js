import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // All variables, not just VITE_*: API_PROXY_TARGET is for the dev server only
  // and never reaches the browser bundle.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      tailwindcss(),
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
      }),
      react(),
    ],
    server: {
      port: 3000,
      // Forwards /api to a local backend during development, so the browser sees
      // one origin and CORS never comes up. Used when VITE_API_URL is `/api`.
      proxy: env.API_PROXY_TARGET
        ? { '/api': { target: env.API_PROXY_TARGET, changeOrigin: true } }
        : undefined,
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      // Tests stub `fetch` themselves. Set here so a developer's .env.local can't change them.
      env: { VITE_API_MOCK: 'false', VITE_API_URL: '/api' },
      unstubGlobals: true,
    },
  }
})
