import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ChevronLeftIcon, ChevronRightIcon } from '../../../components/icons'
import { AreaLink, BackLink, ButtonLink } from '../../../components/links'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../../components/menu'
import { RecordHeader, RecordPending } from '../../../components/record'
import { Row, Rows } from '../../../components/rows'
import { toast } from '../../../components/toaster'
import { Badge, Card, CardHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { addressLines } from '../../../features/customers/model'
import type { Address } from '../../../features/customers/model'
import {
  destinationsQuery,
  gatewaysQuery,
  orderActionPermissions,
  orderActions,
  ordersResource,
  useGatewayName,
} from '../../../features/orders/api'
import { FinancialBadge, FulfillmentBadge, ReturnBadge } from '../../../features/orders/badges'
import { lineName } from '../../../features/orders/draft'
import { DetailsDialog } from './-components/details-dialog'
import {
  AddDialog,
  ApproveDialog,
  CancelDialog,
  DeclineDialog,
  MoveDialog,
  PayDialog,
  RefundDialog,
  RemoveDialog,
  ShipDialog,
  TrackingDialog,
} from './-components/dialogs'
import { ReturnCard } from './-components/return-card'
import { CancelShipmentDialog } from './-components/parcel-actions'
import { ExchangeDialog, ReceiveDialog, ReturnDialog } from './-components/return-dialogs'
import {
  cancelReasonName,
  describeEvent,
  expectedGateway,
  orderOrigin,
  paysFirst,
} from '../../../features/orders/model'
import type { Order } from '../../../features/orders/model'
import { OrderItems, unshipped } from './-components/order-items'
import { PackingSlips } from '../../../features/orders/packing-slips'
import { PaymentLinkButton } from './-components/payment-link'
import { neighbours } from '../../../features/orders/queue'
import { companiesQuery, deliveryOptionsQuery } from '../../../features/carriers/api'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import type { Permission } from '../../../lib/auth/permissions'
import { formatDate, formatDateTime, taxName } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { formatPhone } from '../../../lib/phone'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'
import { languageLabels } from '../../../features/regional/api'
import { shopRegion } from '../../../lib/region'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/orders_/$orderId')({
  params: idParam('orderId'),
  context: ({ params }) => ({ orderQuery: ordersResource.queries.detail(params.orderId) }),
  loader: async ({ context: { queryClient, auth, orderQuery }, params }) => {
    // For the dialogs, which would change under someone's hands if they had to wait for it.
    const ships = allows(auth.getUser(), 'orders.ship')
    if (ships) {
      deferQuery(queryClient, deliveryOptionsQuery(params.orderId))
    }
    deferQuery(queryClient, gatewaysQuery)
    const [order] = await Promise.all([
      loadQuery(queryClient, orderQuery),
      loadQuery(queryClient, companiesQuery),
    ])
    if (ships && unshipped(order).some(({ movable }) => movable)) {
      deferQuery(queryClient, destinationsQuery(order.id))
    }
    return order
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.number ?? m.order(), m.orders()) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.orders_not_found()}
      description={m.orders_theres_no_order()}
      action={<ButtonLink to="/orders">{m.orders_all_orders()}</ButtonLink>}
    />
  ),
  component: OrderPage,
})

/** Which dialog is open. */
type Open =
  | { name: 'pay' | 'refund' | 'add' | 'remove' | 'cancel' | 'return' | 'details' }
  | { name: 'ship' | 'tracking' | 'receive' | 'exchange' | 'approve' | 'decline'; id: number }
  /** What these are about is gone from the order before they can say that it worked. */
  | { name: 'move'; shipment: Order['fulfillmentOrders'][number] }
  | { name: 'unship'; parcel: Order['fulfillments'][number] }

type Step = { label: string; open: Open; needs: Permission }

/** What an order needs next, and what else can be done to it. */
function orderSteps(order: Order) {
  const cancelled = order.cancelledAt !== null
  const pay: Array<Step> =
    order.balance < 0
      ? [{ label: m.orders_record_payment(), open: { name: 'pay' }, needs: 'orders.pay' }]
      : []
  const refund: Array<Step> =
    order.paid > order.refunded
      ? [{ label: m.refund(), open: { name: 'refund' }, needs: 'orders.refund' }]
      : []
  const waiting = cancelled ? [] : unshipped(order)
  const ship = waiting.map(({ id, deliveryMethod, location }): Step => {
    const label = deliveryMethod === 'shipping' ? m.orders_ship() : m.orders_give_to_customer()
    return {
      label: waiting.length > 1 ? m.orders_name_from_location({ name: label, location }) : label,
      open: { name: 'ship', id },
      needs: 'orders.ship',
    }
  })
  const receive = order.returns
    .filter(({ status }) => status === 'open')
    .map(({ id, name }): Step => ({
      label: m.orders_receive_return({ name }),
      open: { name: 'receive', id },
      needs: 'orders.return',
    }))

  // Whoever chose to pay first waits for nothing but their money.
  const payFirst = paysFirst(expectedGateway(order))
  const refused = order.deliveryStatus === 'refused'
  const [next, ...others] = [
    ...(refused ? receive : []),
    ...(payFirst ? pay : []),
    ...ship,
    ...(payFirst ? [] : pay),
    ...(refused ? [] : receive),
    ...(order.balance > 0 ? refund : []),
  ]
  const canReturn = order.fulfillments.some(({ lines }) =>
    lines.some(({ returnable }) => returnable > 0),
  )
  const more: Array<Step> = [
    ...others,
    ...(order.balance > 0 ? [] : refund),
    ...(canReturn
      ? [
          {
            label: m.orders_return_or_exchange(),
            open: { name: 'return' },
            needs: 'orders.return',
          } satisfies Step,
        ]
      : []),
    ...(cancelled
      ? []
      : [{ label: m.add_products(), open: { name: 'add' }, needs: 'orders.edit' } satisfies Step]),
    ...(ship.length > 0
      ? [
          {
            label: m.orders_remove_products(),
            open: { name: 'remove' },
            needs: 'orders.cancel',
          } satisfies Step,
        ]
      : []),
  ]
  return { next: next as Step | undefined, more }
}

function OrderActions({ order, onOpen }: { order: Order; onOpen: (open: Open) => void }) {
  const [printing, setPrinting] = useState(false)
  const archive = useMutation(orderActions.archive(order.id))
  const cancelled = order.cancelledAt !== null
  const archived = order.closedAt !== null
  const can = usePermissions()
  const steps = orderSteps(order)
  // What's next may be someone else's work.
  const next = steps.next && can(steps.next.needs) ? steps.next : undefined
  const more = steps.more.filter(({ needs }) => can(needs))
  // Archived, it would leave the list of orders to ship, and never go out.
  const unshipped = ['unfulfilled', 'partially_fulfilled'].includes(order.fulfillmentStatus)
  const finished =
    can('orders.edit') &&
    !steps.next &&
    !cancelled &&
    !archived &&
    order.deliveryStatus !== 'in_transit' &&
    !order.returns.some(({ status }) => status === 'requested')
  const toggleArchived = () =>
    archive.mutate(
      { archived: !archived },
      {
        onSuccess: () =>
          toast.success(archived ? m.orders_moved_back_to_open_orders() : m.orders_archived()),
        onError: (error) => toast.error(errorMessage(error)),
      },
    )

  return (
    <>
      <Menu>
        <MenuTrigger>{m.more_actions()}</MenuTrigger>
        <MenuContent>
          {more.map(({ label, open }) => (
            <MenuItem key={label} value={label} onSelect={() => onOpen(open)}>
              {label}
            </MenuItem>
          ))}
          <MenuItem value="print" onSelect={() => setPrinting(true)}>
            {m.orders_print_packing_slips()}
          </MenuItem>
          {can('orders.edit') && !cancelled && !finished && (archived || !unshipped) && (
            <MenuItem value="archive" onSelect={toggleArchived}>
              {archived ? m.orders_unarchive() : m.orders_archive()}
            </MenuItem>
          )}
          {can('orders.cancel') && !cancelled && order.fulfillments.length === 0 && (
            <>
              <MenuSeparator />
              <MenuItem value="cancel" destructive onSelect={() => onOpen({ name: 'cancel' })}>
                {m.orders_cancel_order()}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {next && (
        <Button variant="primary" onClick={() => onOpen(next.open)}>
          {next.label}
        </Button>
      )}
      {finished && (
        <Button variant="primary" disabled={archive.isPending} onClick={toggleArchived}>
          {m.orders_archive()}
        </Button>
      )}
      {printing && <PackingSlips orders={[order]} onDone={() => setPrinting(false)} />}
    </>
  )
}

/** On to the next order of the list. They replace this page, so "back" still goes to the list. */
function Siblings({ id }: { id: number }) {
  const { previous, next } = neighbours(id)
  if (previous === undefined && next === undefined) return null
  return (
    <>
      {previous !== undefined && (
        <ButtonLink
          to="/orders/$orderId"
          params={{ orderId: previous }}
          replace
          variant="ghost"
          size="sm"
        >
          <ChevronLeftIcon />
          {m.orders_previous_order()}
        </ButtonLink>
      )}
      {next !== undefined && (
        <ButtonLink
          to="/orders/$orderId"
          params={{ orderId: next }}
          replace
          variant="ghost"
          size="sm"
        >
          {m.orders_next_order()}
          <ChevronRightIcon />
        </ButtonLink>
      )}
    </>
  )
}

function OrderPage() {
  const { orderQuery } = Route.useRouteContext()
  const { data: order } = useSuspenseQuery(orderQuery)
  const can = usePermissions()
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)
  const cancelled = order.cancelledAt !== null
  // Also once nothing is left to ship: the dialog closes itself when it's done.
  const shipping = open?.name === 'ship' && order.fulfillmentOrders.find(({ id }) => id === open.id)
  const receiving = open?.name === 'receive' && order.returns.find(({ id }) => id === open.id)
  const exchanging = open?.name === 'exchange' && order.returns.find(({ id }) => id === open.id)
  const approving = open?.name === 'approve' && order.returns.find(({ id }) => id === open.id)
  const declining = open?.name === 'decline' && order.returns.find(({ id }) => id === open.id)
  const tracking = open?.name === 'tracking' && order.fulfillments.find(({ id }) => id === open.id)

  return (
    <div key={order.id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/orders">{m.orders_all_orders()}</BackLink>}
        title={order.number}
        badges={
          <span className="flex flex-wrap gap-1.5">
            {cancelled && <Badge tone="red">{m.cancelled()}</Badge>}
            {!cancelled && order.closedAt && <Badge>{m.archived()}</Badge>}
            <FinancialBadge status={order.financialStatus} />
            <FulfillmentBadge order={order} />
            <ReturnBadge status={order.returnStatus} />
          </span>
        }
        description={`${formatDateTime(order.createdAt)}${orderOrigin(order)}`}
        siblings={<Siblings id={order.id} />}
        actions={
          orderActionPermissions.some(can) && <OrderActions order={order} onOpen={setOpen} />
        }
      />

      <div className="grid items-start gap-page lg:grid-cols-aside">
        <div className="min-w-0 space-y-page">
          <OrderItems
            order={order}
            onMove={
              can('orders.ship') ? (shipment) => setOpen({ name: 'move', shipment }) : undefined
            }
            onEditParcel={
              can('orders.ship') ? (id) => setOpen({ name: 'tracking', id }) : undefined
            }
            onCancelParcel={
              can('orders.ship') ? (parcel) => setOpen({ name: 'unship', parcel }) : undefined
            }
          />

          {order.returns.map((record) => (
            <ReturnCard
              key={record.id}
              order={order}
              record={record}
              onReceive={() => setOpen({ name: 'receive', id: record.id })}
              onExchange={() => setOpen({ name: 'exchange', id: record.id })}
              onApprove={() => setOpen({ name: 'approve', id: record.id })}
              onDecline={() => setOpen({ name: 'decline', id: record.id })}
            />
          ))}

          <PaymentCard order={order} />
        </div>

        <div className="min-w-0 space-y-page">
          <CustomerCard
            order={order}
            onEdit={
              can('orders.edit') && !cancelled ? () => setOpen({ name: 'details' }) : undefined
            }
          />
          {order.profit && (
            <ProfitCard {...order.profit} taxIncluded={order.taxIncluded && order.taxTotal > 0} />
          )}
          <Timeline order={order} />
        </div>
      </div>

      {open?.name === 'pay' && <PayDialog order={order} onClose={close} />}
      {open?.name === 'refund' && <RefundDialog order={order} onClose={close} />}
      {open?.name === 'add' && <AddDialog order={order} onClose={close} />}
      {open?.name === 'details' && <DetailsDialog order={order} onClose={close} />}
      {open?.name === 'remove' && <RemoveDialog order={order} onClose={close} />}
      {open?.name === 'cancel' && <CancelDialog order={order} onClose={close} />}
      {open?.name === 'return' && <ReturnDialog order={order} onClose={close} />}
      {shipping && <ShipDialog order={order} shipment={shipping} onClose={close} />}
      {open?.name === 'move' && (
        <MoveDialog order={order} shipment={open.shipment} onClose={close} />
      )}
      {open?.name === 'unship' && (
        <CancelShipmentDialog order={order} parcel={open.parcel} onClose={close} />
      )}
      {receiving && <ReceiveDialog order={order} record={receiving} onClose={close} />}
      {exchanging && <ExchangeDialog order={order} record={exchanging} onClose={close} />}
      {approving && <ApproveDialog order={order} record={approving} onClose={close} />}
      {declining && <DeclineDialog order={order} record={declining} onClose={close} />}
      {tracking && <TrackingDialog order={order} parcel={tracking} onClose={close} />}
    </div>
  )
}

function PaymentCard({ order }: { order: Order }) {
  const can = usePermissions()
  const gatewayName = useGatewayName()
  const shipping = order.shippingLines.map(({ title }) => title).join(', ')
  // Payments that were only expected are clutter once they're settled.
  const transactions = order.transactions.filter(({ status }) => status !== 'pending')
  const chosen = expectedGateway(order)
  return (
    <Card>
      <CardHeader title={m.orders_payment()} />
      <Rows>
        <Row label={m.subtotal()} value={formatMoney(order.subtotal)} />
        {order.discounts.map((discount, index) => (
          <Row
            key={index}
            label={<DiscountLabel order={order} {...discount} />}
            value={formatMoney(-discount.amount)}
          />
        ))}
        <Row
          label={shipping ? m.orders_shipping_name({ name: shipping }) : m.shipping()}
          value={formatMoney(order.shippingTotal)}
        />
        {order.taxTotal > 0 && !order.taxIncluded && (
          <Row label={m.tax()} value={formatMoney(order.taxTotal)} />
        )}
        <Row label={m.total()} value={formatMoney(order.total)} strong />
        {order.taxTotal > 0 && order.taxIncluded && (
          <Row
            label={m.orders_includes_tax({ tax: taxName() })}
            value={formatMoney(order.taxTotal)}
          />
        )}
        {order.currentTotal !== order.total && (
          <Row label={m.orders_after_changes()} value={formatMoney(order.currentTotal)} strong />
        )}
        <div className="my-1 border-t border-divider" />
        {transactions.map((transaction) => (
          <Row
            key={transaction.id}
            label={
              <>
                {transaction.kind === 'refund' ? m.refunded() : m.paid()}
                {transaction.status !== 'success' &&
                  ` (${transaction.status === 'failure' ? m.orders_failed() : transaction.status})`}
                <span className="block text-muted-foreground">
                  {gatewayName(transaction.gateway)}, {formatDate(transaction.createdAt)}
                </span>
              </>
            }
            value={formatMoney(
              transaction.kind === 'refund' ? -transaction.amount : transaction.amount,
            )}
          />
        ))}
        {order.expected > 0 && (
          <Row
            label={
              <>
                {m.orders_waiting_for_old_items()}
                <span className="block text-muted-foreground">
                  {m.orders_new_items_were_sent_first()}
                </span>
              </>
            }
            value={formatMoney(order.expected)}
          />
        )}
        {order.balance < 0 && (
          <Row
            label={
              <>
                {m.orders_still_to_collect()}
                {chosen && (
                  <span className="block font-normal text-muted-foreground">
                    {m.orders_pays_by({ gateway: gatewayName(chosen) })}
                  </span>
                )}
              </>
            }
            value={formatMoney(-order.balance)}
            strong
          />
        )}
        {order.balance > 0 && (
          <Row label={m.orders_to_refund_to_customer()} value={formatMoney(order.balance)} strong />
        )}
        {can('orders.pay') && order.balance < 0 && <PaymentLinkButton order={order} />}
      </Rows>
    </Card>
  )
}

function DiscountLabel({
  order,
  title,
  code,
  staff,
  lineId,
}: Order['discounts'][number] & { order: Order }) {
  if (staff === null) return code && code !== title ? `${title} (${code})` : title
  const who = { staff: staff || m.staff_member() }
  return (
    <>
      {lineId === null
        ? m.orders_taken_off_by(who)
        : m.orders_taken_off_by_for({ ...who, name: lineName(order, lineId) })}
      {title && <span className="block text-muted-foreground">{title}</span>}
    </>
  )
}

function ProfitCard({
  goods,
  cost,
  taxIncluded,
}: NonNullable<Order['profit']> & { taxIncluded: boolean }) {
  if (goods === 0 && cost === 0) return null // Cancelled, or everything came back.
  const share = cost !== null && goods > 0 && Math.round(((goods - cost) / goods) * 100)
  return (
    <Card>
      <CardHeader title={m.orders_profit_of_order()} />
      <Rows>
        <Row label={m.goods()} value={formatMoney(goods)} />
        <Row label={m.cost()} value={cost === null ? m.orders_incomplete() : formatMoney(-cost)} />
        {cost !== null && (
          <Row
            label={share === false ? m.gross_profit() : m.orders_gross_profit({ share })}
            value={formatMoney(goods - cost)}
            strong
          />
        )}
        <p className="text-muted-foreground">
          {cost === null
            ? m.orders_some_products_have_no_cost()
            : taxIncluded
              ? m.orders_goods_after_discounts_returns({ tax: taxName() })
              : m.orders_goods_after_discounts_and_returns()}
        </p>
      </Rows>
    </Card>
  )
}

function AddressBlock({ title, address }: { title: string; address: Address }) {
  return (
    <div>
      <h3 className="text-muted-foreground">{title}</h3>
      {addressLines(address).map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  )
}

function CustomerCard({ order, onEdit }: { order: Order; onEdit?: () => void }) {
  const lines = (address: Address | null) => (address ? addressLines(address).join() : '')
  const billing =
    lines(order.billingAddress) === lines(order.shippingAddress) ? null : order.billingAddress
  return (
    <Card>
      <CardHeader
        title={m.customer()}
        actions={
          onEdit && (
            <Button
              size="sm"
              variant="ghost"
              className="flush-r"
              aria-label={m.orders_edit_contact_addresses_and_note()}
              onClick={onEdit}
            >
              {m.edit()}
            </Button>
          )
        }
      />
      <div className="space-y-4 px-card pt-3 pb-card text-sm break-words">
        <div>
          {order.customerId === null ? (
            <p className="font-medium">{order.customerName || m.orders_no_name()}</p>
          ) : (
            <AreaLink
              needs="customers.view"
              to="/customers/$customerId"
              params={{ customerId: order.customerId }}
              className="font-medium hover:underline"
            >
              {order.customerName}
            </AreaLink>
          )}
          {order.email && <p>{order.email}</p>}
          {order.phone && <p>{formatPhone(order.phone)}</p>}
        </div>
        {order.language !== shopRegion().region.language && (
          <div>
            <h3 className="text-muted-foreground">{m.orders_customers_language()}</h3>
            <p>{languageLabels[order.language]}</p>
          </div>
        )}
        {order.shippingAddress && (
          <AddressBlock title={m.orders_deliver_to()} address={order.shippingAddress} />
        )}
        {billing && <AddressBlock title={m.orders_billing_address()} address={billing} />}
        {order.note && (
          <div>
            <h3 className="text-muted-foreground">{m.note()}</h3>
            <p className="whitespace-pre-wrap">{order.note}</p>
          </div>
        )}
        {order.cancelledAt && (
          <div>
            <h3 className="text-muted-foreground">{m.cancelled()}</h3>
            <p>
              {formatDateTime(order.cancelledAt)}
              {order.cancelReason && `: ${cancelReasonName(order.cancelReason)}`}
            </p>
          </div>
        )}
      </div>
    </Card>
  )
}

function Timeline({ order }: { order: Order }) {
  return (
    <Card>
      <CardHeader title={m.activity_log()} />
      <ol className="grid gap-3 px-card pt-3 pb-card text-sm">
        {order.events.map((event) => (
          <li key={event.id}>
            <p>{describeEvent(event)}</p>
            <p className="text-muted-foreground">
              {formatDateTime(event.createdAt)}
              {event.actor && `, ${event.actor}`}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  )
}
