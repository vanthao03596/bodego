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
import { formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import type { BulkSelection } from '../../../../lib/use-list-selection'
import { useOnceKey } from '../../../../lib/use-once-key'
import { cn, errorMessage } from '../../../../lib/utils'
import { batchActions, getOrders } from '../../../../features/orders/api'
import { lastCarrier, rememberCarrier } from '../../../../features/orders/carrier'
import { gatewayLabels, gateways } from '../../../../features/orders/model'
import type { Gateway, Order, OrderRow } from '../../../../features/orders/model'
import { PackingSlips } from '../../../../features/orders/packing-slips'
import { t } from '../../../../lib/text'

const canShip = (order: OrderRow) =>
  !order.cancelledAt && ['unfulfilled', 'partially_fulfilled'].includes(order.fulfillmentStatus)
const onItsWay = (order: OrderRow) => order.deliveryStatus === 'in_transit'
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
    message: (count: string) => string,
  ) =>
    mutation.mutate(
      { orderIds: changed.map(({ id }) => id) },
      {
        onSuccess: ({ results }) => {
          const failed = results.flatMap(({ error }) => error ?? [])
          if (failed.length > 1) {
            toast.error(
              t('{count} đơn chưa được. Ví dụ: {error}', {
                count: formatCount(failed.length),
                error: failed[0],
              }),
            )
          } else if (failed.length > 0) toast.error(failed[0])
          else toast.success(message(formatCount(results.length)))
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
        <SelectionBar noun={t('đơn // noun')} count={orders.length} more={more} onClear={onClear}>
          {toShip.length > 0 && (
            <Button variant="primary" onClick={() => setOpen({ name: 'ship', orders: toShip })}>
              {t('Giao hàng ({count})', { count: formatCount(toShip.length) })}
            </Button>
          )}
          {toDeliver.length > 0 && (
            <Button
              disabled={deliver.isPending}
              onClick={() =>
                ask(
                  t('Khách của {count} đơn đã nhận hàng?', {
                    count: formatCount(toDeliver.length),
                  }),
                  () =>
                    change(deliver, toDeliver, (count) =>
                      t('Khách của {count} đơn đã nhận hàng.', { count }),
                    ),
                )
              }
            >
              {t('Khách đã nhận ({count})', { count: formatCount(toDeliver.length) })}
            </Button>
          )}
          {toPay.length > 0 && (
            <Button onClick={() => setOpen({ name: 'pay', orders: toPay })}>
              {t('Ghi nhận thanh toán ({count})', { count: formatCount(toPay.length) })}
            </Button>
          )}
          <Button disabled={print.isPending} onClick={() => print.mutate()}>
            <BusyLabel busy={print.isPending}>{t('In phiếu giao hàng')}</BusyLabel>
          </Button>
          {toArchive.length > 0 && (
            <Button
              disabled={archive.isPending}
              onClick={() =>
                ask(t('Lưu trữ {count} đơn?', { count: formatCount(toArchive.length) }), () =>
                  change(archive, toArchive, (count) => t('Đã lưu trữ {count} đơn.', { count })),
                )
              }
            >
              {t('Lưu trữ ({count})', { count: formatCount(toArchive.length) })}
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
      {said} {t('Còn {count} đơn chưa được, lý do ở bên dưới.', { count: formatCount(left) })}
    </p>
  )
}

function ShipManyDialog({ orders, onDone, onClose }: ManyDialogProps) {
  const key = useOnceKey()
  const { left, worked, errorOf, take } = useLeft(orders)
  const [carrier, setCarrier] = useState(lastCarrier)
  const [numbers, setNumbers] = useState<Record<number, string>>({})
  const setNumber = useCallback(
    (id: number, text: string) => setNumbers((prev) => ({ ...prev, [id]: text })),
    [],
  )
  const ship = useMutation(batchActions.ship())
  return (
    <FormDialog
      title={t('Giao {count} đơn hàng', { count: formatCount(orders.length) })}
      submitLabel={worked > 0 ? t('Thử lại') : t('Xác nhận đã gửi')}
      cancelLabel={worked > 0 ? t('Đóng') : undefined}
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
              toast.success(t('Đã gửi {count} đơn.', { count: formatCount(orders.length) }))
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
        said={t('Đã gửi {count} đơn.', { count: formatCount(worked) })}
      />
      <p className="text-sm text-muted-foreground">
        {t('Giao tất cả sản phẩm còn lại của từng đơn. Mã vận đơn có thể để trống và điền sau.')}
      </p>
      <TextField
        label={t('Đơn vị vận chuyển')}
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
  value,
  onChange,
}: {
  order: OrderRow
  error: string | undefined
  value: string
  onChange: (id: number, text: string) => void
}) {
  return (
    <li>
      <TextField
        label={t('Mã vận đơn {number}, {customer}', {
          number: order.number,
          customer: order.customer,
        })}
        autoComplete="off"
        maxLength={100}
        error={error}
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
  const total = left.reduce((sum, { balance }) => sum - balance, 0)
  return (
    <FormDialog
      title={t('Ghi nhận thanh toán {count} đơn hàng', { count: formatCount(orders.length) })}
      submitLabel={
        worked > 0 ? t('Thử lại') : t('Đã nhận {amount}', { amount: formatMoney(total) })
      }
      cancelLabel={worked > 0 ? t('Đóng') : undefined}
      needsPerson
      pending={pay.isPending}
      error={pay.error}
      onSubmit={() =>
        pay.mutate(
          {
            key,
            gateway,
            items: left.map(({ id, balance }) => ({ orderId: id, amount: -balance })),
          },
          {
            onSuccess: ({ results }) => {
              if (!take(results)) return
              toast.success(
                t('Đã ghi nhận thanh toán {count} đơn.', { count: formatCount(orders.length) }),
              )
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
        said={t('Đã ghi nhận {count} đơn.', { count: formatCount(worked) })}
      />
      <p className="text-sm text-muted-foreground">
        {t('Dành cho tiền bạn đã nhận đủ bên ngoài hệ thống. Khách không bị trừ tiền.')}
      </p>
      <ChoiceField
        label={t('Hình thức')}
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
              <span className="shrink-0 tabular-nums">{formatMoney(-order.balance)}</span>
            </span>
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
