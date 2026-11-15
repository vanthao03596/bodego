import { z } from 'zod'

/**
 * Typed access to the `VITE_*` variables (see `.env.example`). Parsed once at
 * startup, so a typo fails loudly instead of sending requests to `undefined`.
 */
const envSchema = z.object({
  /** Base URL of the backend. A relative path such as `/api` goes through the Vite dev proxy. */
  VITE_API_URL: z.string().min(1).default('/api'),
  /**
   * `true` answers every request from the in-memory mock API in `src/mocks`.
   * When unset it's on for `pnpm dev` and off for production builds.
   */
  VITE_API_MOCK: z.enum(['true', 'false']).optional(),
})

const result = envSchema.safeParse(import.meta.env)
if (!result.success) {
  throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`)
}

export const env = {
  apiUrl: result.data.VITE_API_URL.replace(/\/+$/, ''),
  useMockApi: (result.data.VITE_API_MOCK ?? (import.meta.env.DEV ? 'true' : 'false')) === 'true',
}
