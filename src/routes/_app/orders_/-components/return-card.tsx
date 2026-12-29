import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { Row, Rows } from '../../../../components/rows'
import { toast } from '../../../../components/toaster'
import { Badge, Card, CardHeader } from '../../../../components/ui'
import { orderActions } from '../../../../features/orders/api'
import { lineName } from '../../../../features/orders/draft'
import { returnReasonName, returnStatusBadge } from '../../../../features/orders/model'
import type { Order } from '../../../../features/orders/model'
import { variantName } from '../../../../features/products/model'
import { useCan } from '../../../../lib/auth/auth'
import { counted, formatDateTime } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { errorMessage } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

interface ReturnCardProps {
  order: Order
  record: Order['returns'][number]
  onReceive: () => void
  onExchange: () => void
  onApprove: () => void
  onDecline: () => void
}

export function ReturnCard({
  order,
  record,
  onReceive,
  onExchange,
  onApprove,
  onDecline,
}: ReturnCardProps) {
  const canReturn = useCan('orders.return')
  const [closing, setClosing] = useState(false)
  const closeReturn = useMutation(orderActions.closeReturn(order.id, record.id))
  const isOpen = record.status === 'open'
  const [statusLabel, statusTone] = returnStatusBadge(record.status)
  const exchanged = record.exchange.length > 0
  // The part of what they got that only the rest of the old products would settle.
  const unpaid = Math.min(order.expected, record.value)
  const close = () =>
    closeReturn.mutate(undefined, {
      onSuccess: () => {
        setClosing(false)
        toast.success(m.orders_closed_name({ name: record.name }))
      },
      onError: (error) => {
        if (!closing) toast.error(errorMessage(error)) // The dialog shows its own.
      },
    })
  return (
    <Card>
      <CardHeader
        title={
          exchanged
            ? m.orders_exchange_name({ name: record.name })
            : m.orders_return_name({ name: record.name })
        }
        actions={
          canReturn && isOpen ? (
            <span className="flex gap-2">
              <Button
                disabled={closeReturn.isPending}
                onClick={() => (exchanged ? setClosing(true) : close())}
              >
                {m.orders_stop_waiting_for_items()}
              </Button>
              <Button onClick={onReceive}>{m.receive()}</Button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              {canReturn && record.status === 'requested' && (
                <>
                  <Button onClick={onDecline}>{m.decline()}</Button>
                  <Button variant="primary" onClick={onApprove}>
                    {m.orders_approve()}
                  </Button>
                </>
              )}
            </span>
          )
        }
      />
      <Rows>
        {record.online && (
          <p className="text-muted-foreground">
            {m.orders_sent_from_website_on({ time: formatDateTime(record.createdAt) })}
          </p>
        )}
        {record.lines.map((line) => (
          <Row
            key={line.id}
            label={
              <>
                {lineName(order, line.lineId)}
                <span className="block text-muted-foreground">
                  {returnReasonName(line.reason)}
                  {line.note && `: ${line.note}`}
                </span>
                {line.restockingFee > 0 && (
                  <span className="block text-muted-foreground">
                    {m.orders_restocking_fee_amount({ amount: formatMoney(line.restockingFee) })}
                  </span>
                )}
              </>
            }
            value={m.orders_received({
              count: counted(line.received),
              total: counted(line.quantity),
            })}
          />
        ))}
        {record.shippingFee > 0 && (
          <Row
            label={m.orders_return_postage_customer_pays()}
            value={formatMoney(record.shippingFee)}
          />
        )}
        {record.declineReason && (
          <p>{m.orders_declined_reason({ reason: record.declineReason })}</p>
        )}
      </Rows>
      <Exchange order={order} record={record} onChange={canReturn ? onExchange : undefined} />
      {closing && (
        <ConfirmDialog
          title={m.orders_stop_waiting_for_more_items({ name: record.name })}
          description={
            record.exchangeSentAt === null
              ? m.orders_customer_wont_get_new_items()
              : unpaid > 0
                ? m.orders_customer_has_already_received_new({ amount: formatMoney(unpaid) })
                : m.orders_customer_keeps_what_they_havent()
          }
          confirmLabel={m.orders_stop_waiting_for_items()}
          pending={closeReturn.isPending}
          error={closeReturn.error ? errorMessage(closeReturn.error) : undefined}
          onConfirm={close}
          onCancel={() => {
            setClosing(false)
            closeReturn.reset()
          }}
        />
      )}
    </Card>
  )
}

/** What the customer gets instead of their money. */
function Exchange({
  order,
  record,
  onChange,
}: Pick<ReturnCardProps, 'order' | 'record'> & {
  /** Left out for people who can't. */
  onChange?: () => void
}) {
  const send = useMutation(orderActions.sendExchange(order.id, record.id))
  const { exchange, exchangeSentAt } = record
  const going = record.status === 'open' || record.status === 'requested'
  const waiting = going && exchangeSentAt === null
  // Someone else's parcel that came back by itself: nobody asked for anything.
  const refused = record.lines.some(({ reason }) => reason === 'refused')
  const change = waiting && !refused ? onChange : undefined
  if (exchange.length === 0 && !change) return null

  // Once something is back, the order's own balance says it better.
  const untouched = waiting && record.lines.every(({ received }) => received === 0)
  const difference = record.value - exchange.reduce((sum, { total }) => sum + total, 0)
  return (
    <section className="border-t border-divider">
      <div className="flex min-h-control flex-wrap items-center justify-between gap-2 px-card pt-3">
        <div>
          <h3 className="text-sm font-medium">{m.orders_new_items()}</h3>
          <p className="text-sm text-muted-foreground">{exchangeState(record)}</p>
        </div>
        {change && (
          <span className="flex gap-2">
            {exchange.length > 0 && record.status === 'open' && (
              <Button
                disabled={send.isPending}
                onClick={() =>
                  send.mutate(undefined, {
                    onSuccess: () => toast.success(m.orders_new_items_are_now_ready()),
                    onError: (error) => toast.error(errorMessage(error)),
                  })
                }
              >
                {m.orders_send_new_items_first()}
              </Button>
            )}
            <Button disabled={send.isPending} onClick={change}>
              {exchange.length > 0 ? m.orders_edit_new_items() : m.orders_add_new_items()}
            </Button>
          </span>
        )}
      </div>
      {exchange.length > 0 && (
        <Rows>
          {exchange.map((line) => (
            <Row
              key={line.id}
              label={
                <>
                  {m.name_times_quantity({
                    name: variantName(line.title, line.variantTitle),
                    quantity: counted(line.quantity),
                  })}
                  <span className="block text-muted-foreground">
                    {[
                      line.sku && `SKU ${line.sku}`,
                      line.keepsPrice
                        ? m.orders_at_price_customer_paid()
                        : m.orders_at_todays_price(),
                      line.extraDiscount > 0 &&
                        m.orders_another_off({ amount: formatMoney(line.extraDiscount) }),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </>
              }
              value={formatMoney(line.total)}
            />
          ))}
          {untouched && (
            <Row
              strong
              label={
                difference < 0
                  ? m.orders_customer_pays_after_exchange()
                  : difference > 0
                    ? m.orders_refund_after_exchange()
                    : m.orders_even_exchange()
              }
              value={difference === 0 ? '' : formatMoney(Math.abs(difference))}
            />
          )}
        </Rows>
      )}
      {exchange.length === 0 && <div className="pb-card" />}
    </section>
  )
}

function exchangeState({ exchange, exchangeSentAt, status }: Order['returns'][number]) {
  if (exchange.length === 0) return m.orders_customer_gets_their_money_back()
  if (exchangeSentAt !== null) return m.orders_added_to_order_see_under()
  if (status === 'requested') return m.orders_not_kept_yet()
  if (status !== 'open') return m.orders_not_sent()
  const places = [...new Set(exchange.map(({ location }) => location).filter(Boolean))]
  return m.orders_kept_at_sent_once_all({ places: places.join(', ') })
}
