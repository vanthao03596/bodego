import { createFileRoute, redirect } from '@tanstack/react-router'

import { navigationFor } from '../config/navigation'

export const Route = createFileRoute('/')({
  beforeLoad: async ({ context }) => {
    await context.auth.load()
    const user = context.auth.getUser()
    if (!user) throw redirect({ to: '/login' })
    // The settings are open to everyone, so there is always a page.
    throw redirect({ to: navigationFor(user)[0].items[0].to })
  },
})
