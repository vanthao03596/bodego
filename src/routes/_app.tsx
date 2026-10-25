import { useQueryClient } from '@tanstack/react-query'
import {
  Link,
  Outlet,
  createFileRoute,
  linkOptions,
  redirect,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'

import { auth, useSessionUser } from '../auth'
import { CustomersIcon, DashboardIcon, OrdersIcon, SignOutIcon } from '../components/icons'
import { NetworkMenu } from '../components/network-menu'
import { buttonStyles } from '../components/styles'
import { Avatar } from '../components/ui'

/** Pathless layout: guards every route below it and renders the app shell. */
export const Route = createFileRoute('/_app')({
  beforeLoad: ({ context, location }) => {
    if (!context.auth.isAuthenticated()) {
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
  },
  component: AppLayout,
})

// `linkOptions` type-checks each entry against the route tree while keeping
// the extra `label` and `icon` fields for rendering.
const navigation = linkOptions([
  { to: '/dashboard', label: 'Dashboard', icon: DashboardIcon },
  { to: '/customers', label: 'Customers', icon: CustomersIcon },
  { to: '/orders', label: 'Orders', icon: OrdersIcon },
])

const navLinkStyles =
  'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 data-[status=active]:bg-gray-100 data-[status=active]:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100 dark:data-[status=active]:bg-gray-800 dark:data-[status=active]:text-white'

function AppLayout() {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-gray-200 bg-white px-3 py-4 md:flex dark:border-gray-800 dark:bg-gray-900">
        <Link to="/dashboard" className="px-2.5 text-sm font-semibold tracking-tight">
          Acme Admin
        </Link>
        <nav aria-label="Main" className="mt-6 grid gap-0.5">
          {navigation.map(({ label, icon: Icon, ...options }) => (
            <Link key={options.to} {...options} className={navLinkStyles}>
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-gray-200 bg-white/85 px-4 backdrop-blur md:px-6 dark:border-gray-800 dark:bg-gray-900/85">
          <nav aria-label="Main" className="flex gap-1 md:hidden">
            {navigation.map(({ label, icon: Icon, ...options }) => (
              <Link key={options.to} {...options} className={navLinkStyles} aria-label={label}>
                <Icon />
                <span className="hidden sm:inline">{label}</span>
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <NetworkMenu />
            <UserMenu />
          </div>
        </header>
        <main className="flex-1 px-4 py-6 md:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function UserMenu() {
  const user = useSessionUser()
  const queryClient = useQueryClient()
  const router = useRouter()
  const navigate = useNavigate()

  if (!user) return null

  const signOut = async () => {
    auth.logout()
    await navigate({ to: '/login' })
    // Drop cached queries and loader data so the next person to sign in starts clean.
    queryClient.clear()
    router.clearCache()
  }

  return (
    <div className="flex items-center gap-2 border-l border-gray-200 pl-3 dark:border-gray-800">
      <Avatar name={user.name} />
      <span className="hidden text-sm font-medium lg:inline">{user.name}</span>
      <button
        type="button"
        onClick={signOut}
        className={buttonStyles({ variant: 'ghost', size: 'sm' })}
      >
        <SignOutIcon />
        <span className="sr-only sm:not-sr-only">Sign out</span>
      </button>
    </div>
  )
}
