import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { appConfig } from './config/app'
import { language } from './lib/text'
import { router } from './router'
import './styles.css'

const rootElement = document.getElementById('app')
if (!rootElement) throw new Error('Missing #app element in index.html')

document.documentElement.lang = language
document.title = appConfig.name

createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
