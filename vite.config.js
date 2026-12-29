import { paraglideVitePlugin } from '@inlang/paraglide-js'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [
    tailwindcss(),
    paraglideVitePlugin({ project: './project.inlang' }),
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
      // `/payments` itself is a page of the panel.
      ['/v1', '/auth', '/images', '/pay/', '/payments/', '/carriers/'].map((path) => [
        path,
        'http://localhost:8080',
      ]),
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
