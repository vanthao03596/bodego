import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'

// https://vitejs.dev/config/
export default defineConfig({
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
  },
})
