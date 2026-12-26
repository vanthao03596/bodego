import { createFileRoute, redirect } from '@tanstack/react-router'

/**
 * Signs out, then shows the login page. It's a route rather than a function so
 * that leaving a form with unsaved changes asks first, like any other
 * navigation: "Keep editing" never gets here, and the session is untouched.
 */
export const Route = createFileRoute('/logout')({
  beforeLoad: async ({ context, preload }) => {
    // Hovering a link to this page must not sign anyone out.
    if (preload) return
    await context.auth.logout()
    throw redirect({ to: '/login', replace: true })
  },
})
