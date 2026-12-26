import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { BackButton } from '../../../../components/back-button'
import { NotFoundPanel } from '../../../../components/boundaries'
import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { ArrowLeftIcon, TrashIcon } from '../../../../components/icons'
import { ButtonLink, TabLink, Tabs } from '../../../../components/links'
import { toast } from '../../../../components/toaster'
import { Avatar, Skeleton } from '../../../../components/ui'
import { pageTitle } from '../../../../config/app'
import { usersResource } from '../../../../features/users/api'
import { RoleBadge, UserStatusBadge } from '../../../../features/users/badges'
import type { User } from '../../../../features/users/model'
import { loadQuery } from '../../../../lib/route-loading'
import { parseIdParam } from '../../../../lib/routing'
import { errorMessage } from '../../../../lib/utils'

/*
 * `users_` (trailing underscore) un-nests this route from the list layout: the
 * URL is still `/users/$userId`, but the page doesn't render inside the list's
 * toolbar and doesn't inherit the list's search params.
 */
export const Route = createFileRoute('/_app/users_/$userId')({
  // Parsed once here; every child route and every <Link> sees a number, and
  // `params={{ userId: '42' }}` is a type error.
  params: {
    parse: ({ userId }) => ({ userId: parseIdParam(userId) }),
    stringify: ({ userId }) => ({ userId: String(userId) }),
  },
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
            ? 'Không tìm thấy nhân viên'
            : (match.status === 'success' && loaderData?.name) || 'Nhân viên',
          'Nhân viên',
        ),
      },
    ],
  }),
  pendingComponent: UserPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Không tìm thấy nhân viên"
      description="Không có nhân viên nào với mã này. Có thể đã bị xóa."
      action={<ButtonLink to="/users">Tất cả nhân viên</ButtonLink>}
    />
  ),
  component: UserLayout,
})

function UserLayout() {
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)

  return (
    <div className="space-y-6">
      <BackButton
        fallback={
          <ButtonLink to="/users" variant="ghost" size="sm" className="-ml-2.5">
            <ArrowLeftIcon />
            Tất cả nhân viên
          </ButtonLink>
        }
      />

      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={user.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{user.name}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">{user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RoleBadge role={user.role} />
          <UserStatusBadge status={user.status} />
          <DeleteUserButton user={user} />
        </div>
      </div>

      {/* Each tab is a nested route, so the active tab is part of the URL too. */}
      <Tabs label="Các mục">
        <TabLink to="/users/$userId" params={{ userId: user.id }} activeOptions={{ exact: true }}>
          Tổng quan
        </TabLink>
        <TabLink to="/users/$userId/edit" params={{ userId: user.id }}>
          Sửa
        </TabLink>
      </Tabs>

      <Outlet />
    </div>
  )
}

function DeleteUserButton({ user }: { user: User }) {
  const [confirming, setConfirming] = useState(false)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // The deleted user is still on screen, so their query isn't refetched.
  const remove = useMutation(usersResource.mutations.remove(user.id))
  const busy = remove.isPending || remove.isSuccess

  return (
    <>
      <Button
        size="sm"
        className="text-red-700 dark:text-red-400"
        onClick={() => setConfirming(true)}
      >
        <TrashIcon />
        Xóa
      </Button>
      {confirming && (
        <ConfirmDialog
          title={`Xóa ${user.name}?`}
          description="Người này mất quyền truy cập ngay. Không thể hoàn tác thao tác này."
          confirmLabel={busy ? 'Đang xóa' : 'Xóa nhân viên'}
          pending={busy}
          error={remove.error ? errorMessage(remove.error) : undefined}
          onCancel={() => {
            setConfirming(false)
            remove.reset()
          }}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: async () => {
                // Skips the unsaved-changes prompt if the edit tab is open.
                await navigate({ to: '/users', ignoreBlocker: true })
                // After leaving, so this dialog no longer hides it from screen readers.
                toast.success(`Đã xóa ${user.name}.`)
                // Off screen now, so dropping the cached user can't refetch
                // into a 404. Going Back to their page then shows the
                // not-found panel, never the deleted user.
                queryClient.removeQueries({
                  queryKey: usersResource.keys.detail(user.id),
                  exact: true,
                })
              },
            })
          }
        />
      )}
    </>
  )
}

function UserPending() {
  return (
    <div className="space-y-6" role="status" aria-label="Đang tải">
      <Skeleton className="h-8 w-20" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-56" />
        </div>
      </div>
      <Skeleton className="h-40 max-w-2xl" />
    </div>
  )
}
