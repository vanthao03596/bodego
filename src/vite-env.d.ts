/// <reference types="vite/client" />

/** Read through `src/config/env.ts`, which validates them. See `.env.example`. */
interface ImportMetaEnv {
  readonly VITE_API_URL?: string
  readonly VITE_API_MOCK?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
