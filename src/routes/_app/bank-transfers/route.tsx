import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { bankTransfersResource } from '../../../features/bank-transfers/api'
import {
  bankTransferSortKeys,
  transferStateLabels,
  transferStates,
} from '../../../features/bank-transfers/model'
import { createListSearch } from '../../../lib/crud/list-search'
import { m } from '../../../lib/text'
import { columns } from './-components/columns'

const search = createListSearch({
  sortKeys: bankTransferSortKeys,
  defaultSort: 'sentAt',
  defaultDir: 'desc',
  filters: { state: z.enum(transferStates).optional().catch(undefined) },
})

export const Route = createFileRoute('/_app/bank-transfers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(m.bank_transfers()) }] }),
  component: BankTransfersLayout,
})

function BankTransfersLayout() {
  const { state } = Route.useSearch()
  return (
    <div className="space-y-page">
      <PageHeader title={m.bank_transfers()} description={m.bank_transfers_description()} />
      <ListToolbar
        list="bank-transfers"
        columns={columns}
        file={{ name: m.filename_bank_transfers(), rows: bankTransfersResource.api.export }}
        tabs={{
          label: m.bank_transfers_by_state(),
          views: [
            { label: m.all(), search: {}, selected: state === undefined },
            ...transferStates.map((one) => ({
              label: transferStateLabels[one],
              search: { state: one },
              selected: state === one,
            })),
          ],
        }}
        view={{ state }}
        placeholder={m.bank_transfers_reference_order_amount()}
      />
      <Outlet />
    </div>
  )
}
