import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, Outlet, createFileRoute, useCanGoBack, useRouter } from '@tanstack/react-router'

import { customerQueries } from '../../../../api/queries'
import { NotFoundPanel } from '../../../../components/boundaries'
import { Button } from '../../../../components/button'
import { ArrowLeftIcon } from '../../../../components/icons'
import { ButtonLink } from '../../../../components/links'
import { CustomerStatusBadge, TierBadge } from '../../../../components/status'
import { Avatar, Card, Skeleton } from '../../../../components/ui'
import { formatCount, formatDate, formatMoney, formatRelative } from '../../../../lib/format'
import { parseIdParam } from '../../../../lib/routing'

/*
 * `customers_` (trailing underscore) un-nests this route from the customers
 * list layout: the URL is still `/customers/$customerId`, but the page doesn't
 * render inside the list's toolbar, and it doesn't inherit the list's search params.
 */
export const Route = createFileRoute('/_app/customers_/$customerId')({
  // Parsed once here; every child route and every <Link> sees a number.
  // `params={{ customerId: '42' }}` is a type error.
  params: {
    parse: ({ customerId }) => ({ customerId: parseIdParam(customerId) }),
    stringify: ({ customerId }) => ({ customerId: String(customerId) }),
  },
  // Child routes inherit this context, so the tabs read the same customer query.
  context: ({ params: { customerId } }) => ({
    customerQueryOptions: customerQueries.detail(customerId),
  }),
  // Rejects with `notFound()` for an unknown id. Returned so `head` can use the name.
  loader: ({ context }) =>
    context.queryClient.query({ ...context.customerQueryOptions, staleTime: 'static' }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.name ?? 'Customer'} · Customers · Acme Admin` }],
  }),
  pendingComponent: CustomerPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Customer not found"
      description="There's no customer with that ID. They may have been removed."
      action={<ButtonLink to="/customers">All customers</ButtonLink>}
    />
  ),
  component: CustomerLayout,
})

const tabStyles =
  '-mb-px border-b-2 border-transparent px-1 pb-2.5 text-sm font-medium text-gray-600 hover:text-gray-900 data-[status=active]:border-blue-600 data-[status=active]:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 dark:data-[status=active]:border-blue-400 dark:data-[status=active]:text-white'

function CustomerLayout() {
  const { customerQueryOptions } = Route.useRouteContext()
  const { data: customer } = useSuspenseQuery(customerQueryOptions)

  return (
    <div className="space-y-6">
      <BackButton />

      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={customer.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{customer.name}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">{customer.email}</p>
        </div>
        <div className="flex gap-2">
          <TierBadge tier={customer.tier} />
          <CustomerStatusBadge status={customer.status} />
        </div>
      </div>

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Orders" value={formatCount(customer.ordersCount)} />
        <Stat label="Total spent" value={formatMoney(customer.totalSpentCents)} />
        <Stat
          label="Last order"
          value={customer.lastOrderAt ? formatRelative(customer.lastOrderAt) : 'Never'}
        />
        <Stat label="Customer since" value={formatDate(customer.createdAt)} />
      </dl>

      {/* Each tab is a nested route, so the active tab is part of the URL too. */}
      <nav aria-label="Customer sections" className="flex gap-6 border-b border-gray-200 dark:border-gray-800">
        <Link
          to="/customers/$customerId"
          params={{ customerId: customer.id }}
          activeOptions={{ exact: true }}
          className={tabStyles}
        >
          Overview
        </Link>
        <Link
          to="/customers/$customerId/edit"
          params={{ customerId: customer.id }}
          className={tabStyles}
        >
          Edit details
        </Link>
      </nav>

      <Outlet />
    </div>
  )
}

/**
 * Going back restores the exact list the user came from (filters, sort, page),
 * because all of it is in the URL. Opened from a shared link, there's no
 * history to return to, so it links to the list instead.
 */
function BackButton() {
  const router = useRouter()
  const canGoBack = useCanGoBack()

  if (canGoBack) {
    return (
      <Button variant="ghost" size="sm" className="-ml-2.5" onClick={() => router.history.back()}>
        <ArrowLeftIcon />
        Back
      </Button>
    )
  }
  return (
    <ButtonLink to="/customers" variant="ghost" size="sm" className="-ml-2.5">
      <ArrowLeftIcon />
      All customers
    </ButtonLink>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="px-4 py-3">
      <dt className="text-sm text-gray-600 dark:text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold">{value}</dd>
    </Card>
  )
}

function CustomerPending() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading customer">
      <Skeleton className="h-8 w-20" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-56" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-[4.5rem]" />
        ))}
      </div>
    </div>
  )
}
