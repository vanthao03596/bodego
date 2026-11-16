import { authRoutes } from './auth'
import { dashboardRoutes } from './dashboard'
import { projectRoutes } from './projects'
import { createMockTransport } from './server'
import { userRoutes } from './users'

/*
 * The in-memory mock API, used when `VITE_API_MOCK` is on (the default for
 * `pnpm dev`). Data lives in memory and resets on reload. Once a real backend
 * exists, delete this folder and the `NetworkMenu`, and set `VITE_API_MOCK=false`.
 */
export const mockTransport = createMockTransport([
  ...authRoutes,
  ...userRoutes,
  ...projectRoutes,
  ...dashboardRoutes,
])
