import { paraglideVitePlugin } from '@inlang/paraglide-js'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // The server code reads its settings from process.env, in development as in production.
  Object.assign(process.env, loadEnv(mode, process.cwd(), 'SHOP_'))
  const testing = mode === 'test'
  return {
    plugins: [
      tailwindcss(),
      paraglideVitePlugin({ project: './project.inlang' }),
      !testing && tanstackStart(),
      !testing &&
        nitro({
          // The server sends the styles and the code as they are otherwise, five times as big.
          compressPublicAssets: { gzip: true, brotli: true },
          routeRules: {
            '/**': {
              headers: {
                'x-content-type-options': 'nosniff',
                'x-frame-options': 'DENY',
                // The address of an order page is its key: other sites never get to see it.
                'referrer-policy': 'strict-origin-when-cross-origin',
              },
            },
          },
        }),
      react(),
    ],
  }
})
