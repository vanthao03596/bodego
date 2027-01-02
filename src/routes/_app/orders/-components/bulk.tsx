import { useMutation } from '@tanstack/react-query'
import { memo, useCallback, useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog } from '../../../../components/form-dialog'
import { ChoiceField, TextField } from '../../../../components/form-fields'
import { ConfirmManyDialog, SelectionBar } from '../../../../components/selection-bar'
import { toast } from '../../../../components/toaster'
import { BusyLabel } from '../../../../components/ui'
import { usePermissions } from '../../../../lib/auth/auth'
import { counted } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import type { BulkSelection } from '../../../../lib/use-list-selection'
import { useOnceKey } from '../../../../lib/use-once-key'
import { cn, errorMessage } from '../../../../lib/utils'
import { batchActions, getOrders, useGatewayName } from '../../../../features/orders/api'
import { lastCarrier, rememberCarrier } from '../../../../features/orders/carrier'
import { gatewayLabels, gateways, nextPayment, paysFirst } from '../../../../features/orders/model'
import type { Gateway, Order, OrderRow } from '../../../../features/orders/model'
import { PackingSlips } from '../../../../features/orders/packing-slips'
import { m } from '../../../../lib/text'

const canShip = (order: OrderRow) =>
  !order.cancelledAt && ['unfulfilled', 'partially_fulfilled'].includes(order.fulfillmentStatus)
const onItsWay = (order: OrderRow) => order.deliveryStatus === 'in_transit'
/** Their customers wanted to pay before anything is sent, and haven't yet. */
const owesFirst = ({ gateway, balance }: OrderRow) => paysFirst(gateway) && balance < 0
const canPay = (order: OrderRow) => !order.cancelledAt && order.balance < 0
/** Archiving takes an order out of the way, so it has to be finished. */
const canArchive = (order: OrderRow) =>
  !order.cancelledAt &&
  !order.closedAt &&
  !canShip(order) &&
  !onItsWay(order) &&
  order.balance === 0

/** What can be done to the selected orders. Each button counts the orders it's for. */
export function BulkBar({
  orders,
  selection: { clear: onClear, more, beyondPage },
}: {
  orders: Array<OrderRow>
  selection: BulkSelection
}) {
  // The dialog keeps its orders: shipped ones can leave the list behind it.
  const [open, setOpen] = useState<{ name: 'ship' | 'pay'; orders: Array<OrderRow> } | null>(null)
  const [confirming, setConfirming] = useState<{ title: string; run: () => void } | null>(null)
  const [slips, setSlips] = useState<Array<Order> | null>(null)
  const archive = useMutation(batchActions.archive())
  const deliver = useMutation(batchActions.deliver())
  const print = useMutation({
    mutationFn: () => getOrders(orders.map(({ id }) => id)),
    onSuccess: setSlips,
    onError: (error) => toast.error(errorMessage(error)),
  })
  const close = () => setOpen(null)
  const done = () => {
    close()
    onClear()
  }

  const can = usePermissions()
  const toShip = can('orders.ship') ? orders.filter(canShip) : []
  const toDeliver = can('orders.ship') ? orders.filter(onItsWay) : []
  const toPay = can('orders.pay') ? orders.filter(canPay) : []
  const toArchive = can('orders.edit') ? orders.filter(canArchive) : []

  const change = (
    mutation: typeof archive,
    changed: Array<OrderRow>,
    message: (count: ReturnType<typeof counted>) => string,
  ) =>
    mutation.mutate(
      { orderIds: changed.map(({ id }) => id) },
      {
        onSuccess: ({ results }) => {
          const failed = results.flatMap(({ error }) => error ?? [])
          if (failed.length > 1) {
            toast.error(m.orders_not_done({ count: counted(failed.length), error: failed[0] }))
          } else if (failed.length > 0) toast.error(failed[0])
          else toast.success(message(counted(results.length)))
          onClear()
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    )

  /** Nobody sees all of these orders before the press, so it asks first. */
  const ask = (title: string, run: () => void) =>
    beyondPage ? setConfirming({ title, run }) : run()

  return (
    <>
      {orders.length > 0 && (
        <SelectionBar noun={m.noun_order_short} count={orders.length} more={more} onClear={onClear}>
          {toShip.length > 0 && (
            <Button variant="primary" onClick={() => setOpen({ name: 'ship', orders: toShip })}>
              {m.orders_ship_count({ count: counted(toShip.length) })}
            </Button>
          )}
          {toDeliver.length > 0 && (
            <Button
              disabled={deliver.isPending}
              onClick={() =>
                ask(
                  m.orders_were_orders_delivered_to_customers({ count: counted(toDeliver.length) }),
                  () =>
                    change(deliver, toDeliver, (count) =>
                      m.orders_marked_orders_as_delivered({ count }),
                    ),
                )
              }
            >
              {m.orders_mark_as_delivered_count({ count: counted(toDeliver.length) })}
            </Button>
          )}
          {toPay.length > 0 && (
            <Button onClick={() => setOpen({ name: 'pay', orders: toPay })}>
              {m.orders_record_payment_count({ count: counted(toPay.length) })}
            </Button>
          )}
          <Button disabled={print.isPending} onClick={() => print.mutate()}>
            <BusyLabel busy={print.isPending}>{m.orders_print_packing_slips()}</BusyLabel>
          </Button>
          {toArchive.length > 0 && (
            <Button
              disabled={archive.isPending}
              onClick={() =>
                ask(m.orders_archive_orders({ count: counted(toArchive.length) }), () =>
                  change(archive, toArchive, (count) => m.orders_archived_orders({ count })),
                )
              }
            >
              {m.orders_archive_count({ count: counted(toArchive.length) })}
            </Button>
          )}
        </SelectionBar>
      )}
      {confirming && (
        <ConfirmManyDialog
          title={confirming.title}
          onConfirm={confirming.run}
          onClose={() => setConfirming(null)}
        />
      )}
      {open?.name === 'ship' && (
        <ShipManyDialog orders={open.orders} onDone={done} onClose={close} />
      )}
      {open?.name === 'pay' && <PayManyDialog orders={open.orders} onDone={done} onClose={close} />}
      {slips && <PackingSlips orders={slips} onDone={() => setSlips(null)} />}
    </>
  )
}

interface ManyDialogProps {
  orders: Array<OrderRow>
  /** All of them worked. */
  onDone: () => void
  onClose: () => void
}

/** Which orders of a dialog are left, and why. Those that worked are left out of a retry. */
function useLeft(orders: Array<OrderRow>) {
  const [answers, setAnswers] = useState<ReadonlyMap<number, string | null>>(new Map())
  const left = orders.filter(({ id }) => answers.get(id) !== null)
  return {
    left,
    worked: orders.length - left.length,
    errorOf: (id: number) => answers.get(id) ?? undefined,
    /** Returns whether every order has worked now. */
    take: (results: Array<{ orderId: number; error: string | null }>) => {
      const next = new Map(answers)
      for (const { orderId, error } of results) next.set(orderId, error)
      setAnswers(next)
      return orders.every(({ id }) => next.get(id) === null)
    },
  }
}

function OrderList({ columns = false, children }: { columns?: boolean; children: ReactNode }) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys come from its inputs
    <ul
      // A barcode scanner ends every number with Enter, which would submit all the orders after the
      // first one. It goes to the next box instead, and from the last one to the submit button.
      onKeyDown={(event) => {
        const box = event.target
        if (event.key !== 'Enter' || !(box instanceof HTMLInputElement)) return
        event.preventDefault()
        if (event.repeat) return
        const boxes = [...event.currentTarget.querySelectorAll('input')]
        const next = boxes[boxes.indexOf(box) + 1]
        if (next) {
          next.focus()
          next.select() // As Tab does.
        } else box.form?.querySelector<HTMLElement>('[type=submit]')?.focus()
      }}
      className={cn(
        '-mx-1 grid max-h-[45vh] gap-3 overflow-y-auto px-1 py-0.5 text-sm',
        columns && 'sm:grid-cols-2',
      )}
    >
      {children}
    </ul>
  )
}

function Partly({ worked, left, said }: { worked: number; left: number; said: string }) {
  if (worked === 0) return null
  return (
    <p role="status" className="text-sm">
      {said} {m.orders_are_not_done({ count: counted(left) })}
    </p>
  )
}

function ShipManyDialog({ orders: selected, onDone, onClose }: ManyDialogProps) {
  const key = useOnceKey()
  const [orders, setOrders] = useState(selected)
  const { left, worked, errorOf, take } = useLeft(orders)
  const gatewayName = useGatewayName()
  const unpaid = left.filter(owesFirst)
  const [carrier, setCarrier] = useState(lastCarrier)
  const [numbers, setNumbers] = useState<Record<number, string>>({})
  const setNumber = useCallback(
    (id: number, text: string) => setNumbers((prev) => ({ ...prev, [id]: text })),
    [],
  )
  const ship = useMutation(batchActions.ship())
  return (
    <FormDialog
      title={m.orders_ship_orders({ count: counted(orders.length) })}
      submitLabel={worked > 0 ? m.try_again() : m.orders_mark_as_shipped()}
      cancelLabel={worked > 0 ? m.close() : undefined}
      wide
      pending={ship.isPending}
      error={ship.error}
      onSubmit={() =>
        ship.mutate(
          {
            key,
            carrier: carrier.trim(),
            items: left.map(({ id }) => ({
              orderId: id,
              trackingNumber: (numbers[id] ?? '').trim(),
            })),
          },
          {
            onSuccess: ({ results }) => {
              rememberCarrier(carrier.trim())
              if (!take(results)) return
              toast.success(m.orders_shipped_orders({ count: counted(orders.length) }))
              onDone()
            },
          },
        )
      }
      onClose={onClose}
    >
      <Partly
        worked={worked}
        left={left.length}
        said={m.orders_shipped_orders({ count: counted(worked) })}
      />
      <p className="text-sm text-muted-foreground">{m.orders_ships_everything_thats_left()}</p>
      {unpaid.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <p className="text-warning">
            {m.orders_chose_to_pay_first_count({ count: counted(unpaid.length) })}
          </p>
          {unpaid.length < left.length && (
            <Button onClick={() => setOrders(orders.filter((order) => !owesFirst(order)))}>
              {m.orders_leave_out_count({ count: counted(unpaid.length) })}
            </Button>
          )}
        </div>
      )}
      <TextField
        label={m.orders_carrier()}
        maxLength={100}
        value={carrier}
        onChange={(event) => setCarrier(event.target.value)}
      />
      <OrderList columns>
        {left.map((order) => (
          <ParcelNumber
            key={order.id}
            order={order}
            error={errorOf(order.id)}
            hint={
              order.gateway && owesFirst(order)
                ? m.orders_way_not_received({
                    gateway: gatewayName(order.gateway),
                    amount: formatMoney(-order.balance),
                  })
                : undefined
            }
            value={numbers[order.id] ?? ''}
            onChange={setNumber}
          />
        ))}
      </OrderList>
    </FormDialog>
  )
}

/** On its own, because typing in one must not render the others: there can be 500. */
const ParcelNumber = memo(function ParcelNumber({
  order,
  error,
  hint,
  value,
  onChange,
}: {
  order: OrderRow
  error: string | undefined
  hint: string | undefined
  value: string
  onChange: (id: number, text: string) => void
}) {
  return (
    <li>
      <TextField
        label={m.orders_tracking_number_of({ number: order.number, customer: order.customer })}
        autoComplete="off"
        maxLength={100}
        error={error}
        hint={hint}
        value={value}
        onChange={(event) => onChange(order.id, event.target.value)}
      />
    </li>
  )
})

function PayManyDialog({ orders, onDone, onClose }: ManyDialogProps) {
  const key = useOnceKey()
  const { left, worked, errorOf, take } = useLeft(orders)
  const [gateway, setGateway] = useState<Gateway>('cod')
  const pay = useMutation(batchActions.pay())
  const total = left.reduce((sum, order) => sum + nextPayment(order), 0)
  return (
    <FormDialog
      title={m.orders_record_payment_of_orders({ count: counted(orders.length) })}
      submitLabel={
        worked > 0 ? m.try_again() : m.orders_amount_received({ amount: formatMoney(total) })
      }
      cancelLabel={worked > 0 ? m.close() : undefined}
      needsPerson
      pending={pay.isPending}
      error={pay.error}
      onSubmit={() =>
        pay.mutate(
          {
            key,
            gateway,
            items: left.map((order) => ({ orderId: order.id, amount: nextPayment(order) })),
          },
          {
            onSuccess: ({ results }) => {
              if (!take(results)) return
              toast.success(m.orders_recorded_payment_of_orders({ count: counted(orders.length) }))
              onDone()
            },
          },
        )
      }
      onClose={onClose}
    >
      <Partly
        worked={worked}
        left={left.length}
        said={m.orders_recorded_orders({ count: counted(worked) })}
      />
      <p className="text-sm text-muted-foreground">
        {m.orders_for_money_you_have_received_in_full()}
      </p>
      <ChoiceField
        label={m.paid_by()}
        options={gateways}
        labels={gatewayLabels}
        value={gateway}
        onValueChange={(next) => next && setGateway(next)}
      />
      <OrderList>
        {left.map((order) => (
          <li key={order.id}>
            <span className="flex justify-between gap-4">
              <span className="min-w-0">
                {order.number}, {order.customer}
              </span>
              <span className="shrink-0 tabular-nums">{formatMoney(nextPayment(order))}</span>
            </span>
            {nextPayment(order) < -order.balance && (
              <span className="text-muted-foreground">
                {m.orders_more_when_the_rest_arrives({
                  amount: formatMoney(-order.balance - nextPayment(order)),
                })}
              </span>
            )}
            {errorOf(order.id) && (
              <span role="alert" className="text-danger">
                {errorOf(order.id)}
              </span>
            )}
          </li>
        ))}
      </OrderList>
    </FormDialog>
  )
}
