import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { PickedList, SearchPicker } from '../../../../components/search-picker'
import { toast } from '../../../../components/toaster'
import { Badge, Skeleton } from '../../../../components/ui'
import { bankTransfersResource, chooseOrder } from '../../../../features/bank-transfers/api'
import type { BankTransfer } from '../../../../features/bank-transfers/model'
import { ordersResource } from '../../../../features/orders/api'
import type { OrderRow } from '../../../../features/orders/model'
import { useCan } from '../../../../lib/auth/auth'
import { formatDate, formatDateTime } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import { errorMessage } from '../../../../lib/utils'

/** What staff can do with money that isn't on an order. */
export function TransferActions({ transfer }: { transfer: BankTransfer }) {
  const canRecord = useCan('orders.pay')
  const [choosing, setChoosing] = useState(false)
  const update = useMutation(bankTransfersResource.mutations.update(transfer.id))
  const state = transfer.ignored ? (
    <Badge>{m.bank_transfers_not_for_order()}</Badge>
  ) : (
    <Badge tone="amber">{m.bank_transfers_no_order_yet()}</Badge>
  )
  if (!canRecord) return state

  const ignore = (ignored: boolean) =>
    update.mutate(
      { ignored },
      {
        onSuccess: () =>
          toast.success(
            ignored ? m.bank_transfers_marked_as_not_for_order() : m.bank_transfers_put_it_back(),
          ),
        onError: (error) => toast.error(errorMessage(error)),
      },
    )
  return (
    <span className="flex items-center gap-1 whitespace-nowrap max-md:flex-wrap">
      {transfer.ignored ? (
        <>
          {state}
          <Button
            variant="ghost"
            size="sm"
            disabled={update.isPending}
            onClick={() => ignore(false)}
          >
            {m.bank_transfers_put_back()}
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="flush-l text-link"
            onClick={() => setChoosing(true)}
          >
            {m.bank_transfers_choose_order()}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={update.isPending}
            onClick={() => ignore(true)}
          >
            {m.bank_transfers_not_for_order()}
          </Button>
        </>
      )}
      {choosing && <ChooseOrderDialog transfer={transfer} onClose={() => setChoosing(false)} />}
    </span>
  )
}

const newest = { sort: 'createdAt', dir: 'desc', page: 1 } as const

const describe = ({ id, number, customer, createdAt, balance }: OrderRow) => ({
  key: String(id),
  label: [number, customer].filter(Boolean).join(' '),
  detail: [
    balance < 0 && m.bank_transfers_left({ amount: formatMoney(-balance) }),
    formatDate(createdAt),
  ]
    .filter(Boolean)
    .join(', '),
})

function ChooseOrderDialog({
  transfer: { id, amount, content, sentAt },
  onClose,
}: {
  transfer: BankTransfer
  onClose: () => void
}) {
  const save = useMutation(chooseOrder(id))
  const [order, setOrder] = useState<OrderRow | null>(null)
  const likely = useQuery(
    ordersResource.queries.list({ ...newest, needs: 'payment', due: amount, pageSize: 5 }),
  )
  const found = likely.data?.items ?? []

  return (
    <FormDialog
      title={m.bank_transfers_which_order()}
      submitLabel={m.orders_record_payment()}
      needsPerson
      wide
      pending={save.isPending}
      error={save.error}
      disabled={order === null}
      onSubmit={() => {
        if (!order) return
        save.mutate(
          { orderId: order.id },
          closeWith(
            onClose,
            m.bank_transfers_recorded_on_order({
              amount: formatMoney(amount),
              number: order.number,
            }),
          ),
        )
      }}
      onClose={onClose}
    >
      <div className="rounded-md bg-muted px-3 py-2 text-sm">
        <p className="flex justify-between gap-4">
          <span className="font-semibold tabular-nums">{formatMoney(amount)}</span>
          <span className="text-muted-foreground">{formatDateTime(sentAt)}</span>
        </p>
        <p className="mt-1 break-words">{content}</p>
      </div>
      {order ? (
        <>
          <PickedList items={[order]} option={describe} onRemove={() => setOrder(null)} />
          <p className="text-sm text-muted-foreground">{outcome(amount, order)}</p>
        </>
      ) : likely.isPending ? (
        // Nothing to type in yet: it would get the focus, and open over what comes here.
        <Skeleton className="h-control" />
      ) : (
        <>
          {found.length > 0 && (
            <div className="grid gap-2">
              <p className="text-sm font-medium">
                {m.bank_transfers_orders_with_exactly_this_left()}
              </p>
              <ul className="grid gap-2">
                {found.map((one) => {
                  const { key, label, detail } = describe(one)
                  return (
                    <li key={key}>
                      <Button className="w-full justify-between" onClick={() => setOrder(one)}>
                        <span className="min-w-0 truncate">{label}</span>
                        <span className="text-xs text-muted-foreground">{detail}</span>
                      </Button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          <SearchPicker
            label={found.length > 0 ? m.bank_transfers_find_order() : m.order()}
            placeholder={m.orders_name_phone_order_tracking()}
            query={(q) => ordersResource.queries.list({ ...newest, q, pageSize: 10 })}
            items={({ items }) => items}
            option={describe}
            onPick={setOrder}
          />
        </>
      )}
    </FormDialog>
  )
}

/** What the money does to the order. */
function outcome(amount: number, { number, balance }: OrderRow) {
  const left = -balance - amount
  if (left === 0) return m.bank_transfers_pays_it_in_full({ number })
  return left > 0
    ? m.bank_transfers_still_left({ number, amount: formatMoney(left) })
    : m.bank_transfers_too_much({ number, amount: formatMoney(-left) })
}
