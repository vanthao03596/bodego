import { createFileRoute, redirect } from '@tanstack/react-router'

import { homeLink } from '../config/navigation'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect(homeLink)
  },
})
