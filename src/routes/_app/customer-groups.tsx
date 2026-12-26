import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { SimpleList } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allGroupsQuery, groupsResource } from '../../features/customers/api'
import { groupFormSchema } from '../../features/customers/model'
import type { CustomerGroup } from '../../features/customers/model'
import { formatCount } from '../../lib/format'
import { wholeText } from '../../lib/money'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'

export const Route = createFileRoute('/_app/customer-groups')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allGroupsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Customer groups') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: GroupsPage,
})

function GroupsPage() {
  const { data } = useSuspenseQuery(allGroupsQuery)
  return (
    <SimpleList
      title="Customer groups"
      description="Discounts can be limited to a group."
      noun="group"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Name',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'minOrders',
          header: 'Joins by itself',
          cell: ({ minOrders }) =>
            minOrders === null
              ? 'Never'
              : minOrders === 1
                ? 'After the first order'
                : `After ${formatCount(minOrders)} orders`,
        },
        {
          id: 'memberCount',
          header: 'Added by hand',
          align: 'right',
          cell: ({ id, memberCount }) =>
            memberCount > 0 ? (
              <Link
                to="/customers"
                search={{ groupId: id }}
                className="text-blue-600 hover:underline dark:text-blue-400"
              >
                {formatCount(memberCount)}
              </Link>
            ) : (
              0
            ),
        },
      ]}
      remove={groupsResource.mutations.remove}
      deleteDescription="The customers in it stay. A group that a discount is limited to can't be deleted."
      form={(group, onClose) => <GroupDialog group={group} onClose={onClose} />}
    />
  )
}

function GroupDialog({ group, onClose }: { group: CustomerGroup | null; onClose: () => void }) {
  const create = useMutation(groupsResource.mutations.create())
  const update = useMutation(groupsResource.mutations.update(group?.id ?? 0))
  const save = group ? update : create
  const done = {
    onSuccess: ({ name }: CustomerGroup) => {
      onClose()
      toast.success(`Saved ${name}.`)
    },
  }
  const {
    register,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: groupFormSchema,
    values: { name: group?.name ?? '', minOrders: wholeText(group?.minOrders) },
    serverError: save.error,
    onSubmit: (values, changes) =>
      group ? update.mutate(changes, done) : create.mutate(values, done),
  })

  return (
    <FormDialog
      title={group ? 'Edit group' : 'New group'}
      submitLabel="Save"
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Name"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField
        label="Orders needed to join by itself"
        inputMode="numeric"
        autoComplete="off"
        hint="Leave empty to only add customers by hand, on their own page."
        error={errors.minOrders?.message}
        {...register('minOrders')}
      />
    </FormDialog>
  )
}
