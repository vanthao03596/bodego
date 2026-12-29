import { useSuspenseQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute } from '@tanstack/react-router'

import { BackButton } from '../../../../components/back-button'
import { NotFoundPanel } from '../../../../components/boundaries'
import { BackLink, ButtonLink, TabLink, Tabs } from '../../../../components/links'
import { DeleteButton } from '../../../../components/record'
import { Avatar, Skeleton } from '../../../../components/ui'
import { pageTitle } from '../../../../config/app'
import { usersResource } from '../../../../features/users/api'
import { RoleBadge, UserStatusBadge } from '../../../../features/users/badges'
import { loadQuery } from '../../../../lib/route-loading'
import { idParam } from '../../../../lib/routing'
import { m } from '../../../../lib/text'

/*
 * `users_` (trailing underscore) un-nests this route from the list layout: the
 * URL is still `/users/$userId`, but the page doesn't render inside the list's
 * toolbar and doesn't inherit the list's search params.
 */
export const Route = createFileRoute('/_app/users_/$userId')({
  // Parsed once here; every child route and every <Link> sees a number, and
  // `params={{ userId: '42' }}` is a type error.
  params: idParam('userId'),
  // Child routes inherit this context, so the tabs read the same query.
  context: ({ params: { userId } }) => ({
    userQueryOptions: usersResource.queries.detail(userId),
  }),
  // Rejects with `notFound()` for an unknown id. Returned so `head` can use the name.
  loader: ({ context }) => loadQuery(context.queryClient, context.userQueryOptions),
  // `loaderData` outlives a failed reload (the user was deleted, say), so the
  // name is only used while the latest load succeeded.
  head: ({ match, loaderData }) => ({
    meta: [
      {
        title: pageTitle(
          match.status === 'notFound'
            ? m.users_staff_member_not_found()
            : (match.status === 'success' && loaderData?.name) || m.staff_member(),
          m.staff(),
        ),
      },
    ],
  }),
  pendingComponent: UserPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.users_staff_member_not_found()}
      description={m.users_theres_no_staff_member()}
      action={<ButtonLink to="/users">{m.users_all_staff()}</ButtonLink>}
    />
  ),
  component: UserLayout,
})

function UserLayout() {
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)
  const navigate = Route.useNavigate()

  return (
    <div className="max-w-2xl space-y-page">
      <div className="space-y-4">
        <BackButton fallback={<BackLink to="/users">{m.users_all_staff()}</BackLink>} />

        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={user.name} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words">{user.name}</h1>
            <p className="text-sm text-muted-foreground">{user.email}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RoleBadge role={user.role} admin={user.admin} />
            <UserStatusBadge status={user.status} />
            <DeleteButton
              needs="admin"
              name={user.name}
              description={m.users_they_lose_access_right_away()}
              mutation={usersResource.mutations.remove(user.id)}
              queryKey={userQueryOptions.queryKey}
              leave={() => navigate({ to: '/users', ignoreBlocker: true })}
            />
          </div>
        </div>
      </div>

      {/* Each tab is a nested route, so the active tab is part of the URL too. */}
      <Tabs label={m.users_sections()}>
        <TabLink to="/users/$userId" params={{ userId: user.id }} activeOptions={{ exact: true }}>
          {m.overview()}
        </TabLink>
        <TabLink to="/users/$userId/edit" params={{ userId: user.id }}>
          {m.edit()}
        </TabLink>
      </Tabs>

      <Outlet />
    </div>
  )
}

function UserPending() {
  return (
    <div className="max-w-2xl space-y-page" role="status" aria-label={m.loading()}>
      <Skeleton className="h-control-sm w-20" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-56" />
        </div>
      </div>
      <Skeleton className="h-40" />
    </div>
  )
}
