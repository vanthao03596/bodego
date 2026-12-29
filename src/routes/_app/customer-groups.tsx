import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { AreaLink } from '../../components/links'
import { SimpleList, nameColumn } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allGroupsQuery, groupsResource } from '../../features/customers/api'
import { GroupDialog } from '../../features/customers/group-dialog'
import { counted, formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/customer-groups')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allGroupsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.customer_groups()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: GroupsPage,
})

function GroupsPage() {
  const { data } = useSuspenseQuery(allGroupsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title={m.customer_groups()}
      description={m.customer_groups_discount_can()}
      noun={m.noun_group}
      rows={data.items}
      columns={[
        nameColumn,
        {
          id: 'minOrders',
          header: m.customer_groups_joins_automatically(),
          cell: ({ minOrders }) =>
            minOrders === null
              ? m.no()
              : minOrders === 1
                ? m.customer_groups_after_first_order()
                : m.customer_groups_after_orders({ count: counted(minOrders) }),
        },
        {
          id: 'memberCount',
          header: m.customer_groups_added_by_hand(),
          align: 'right',
          cell: ({ id, memberCount }) =>
            memberCount > 0 ? (
              <AreaLink needs="customers.view" to="/customers" search={{ groupId: id }}>
                {formatCount(memberCount)}
              </AreaLink>
            ) : (
              0
            ),
        },
      ]}
      remove={groupsResource.mutations.remove}
      deleteDescription={m.customer_groups_customers_in_it_stay()}
      form={(group, onClose) => <GroupDialog group={group} onClose={onClose} />}
    />
  )
}
