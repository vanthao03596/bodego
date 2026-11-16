import { linkOptions } from '@tanstack/react-router'

import { DashboardIcon, FolderIcon, UsersIcon } from '../components/icons'

/** Where the app sends people by default: after sign-in, from `/`, and from 404 pages. */
export const homeLink = linkOptions({ to: '/dashboard' })

/**
 * Sidebar entries. `linkOptions` type-checks each `to` against the route tree,
 * so a typo or a deleted route is a compile error. Add each new list page here.
 */
export const navigation = linkOptions([
  { to: '/dashboard', label: 'Dashboard', icon: DashboardIcon },
  { to: '/users', label: 'Users', icon: UsersIcon },
  { to: '/projects', label: 'Projects', icon: FolderIcon },
])
