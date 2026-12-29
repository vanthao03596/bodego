import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ListResults } from '../../../components/list'
import { EmptyState, ListSkeleton } from '../../../components/ui'
import { bankTransfersResource } from '../../../features/bank-transfers/api'
import { loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'
import { columns } from './-components/columns'

export const Route = createFileRoute('/_app/bank-transfers/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: bankTransfersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: BankTransfersResults,
})

function BankTransfersResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { q, state, sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="bank-transfers"
      data={data}
      caption={m.bank_transfers()}
      noun={m.noun_bank_transfer}
      columns={columns}
      sort={{ sort, dir }}
      view={{ state }}
      empty={
        q === '' &&
        state === undefined && (
          <EmptyState
            title={m.bank_transfers_none_yet()}
            description={m.bank_transfers_connect_first()}
          />
        )
      }
    />
  )
}
