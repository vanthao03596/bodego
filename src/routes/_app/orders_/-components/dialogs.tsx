import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { CheckboxField, ChoiceField, TextField } from '../../../../components/form-fields'
import { NumberField } from '../../../../components/number-input'
import { PickedList } from '../../../../components/search-picker'
import { toast } from '../../../../components/toaster'
import { Quantities, ScanField, useQuantities } from '../../../../components/quantities'
import { counted } from '../../../../lib/format'
import { formatMoney, moneyText, parseMoney } from '../../../../lib/money'
import { useOnceKey } from '../../../../lib/use-once-key'
import { variantName } from '../../../../features/products/model'
import type { VariantRow } from '../../../../features/products/model'
import { VariantPicker } from '../../../../features/products/variant-picker'
import {
  emailsQuery,
  orderActions,
  updateTracking,
  useGateway,
} from '../../../../features/orders/api'
import { lastCarrier, rememberCarrier } from '../../../../features/orders/carrier'
import {
  cancelReasonLabels,
  cancelReasons,
  expectedGateway,
  gatewayLabels,
  gateways,
  paidThrough,
  toldReasons,
} from '../../../../features/orders/model'
import { lineName } from '../../../../features/orders/draft'
import type { CancelReason, Gateway, Order } from '../../../../features/orders/model'
import { m } from '../../../../lib/text'
import { useCarrier } from './carrier'

/*
 * One dialog per thing that can be done to an order. They only collect the
 * input: what's allowed is decided by the API, whose message shows in the dialog.
 */

export interface DialogProps {
  order: Order
  onClose: () => void
}

/** An amount with its text and value; `amount` is NaN while it isn't one. */
function useAmount(initial: number) {
  const [text, setText] = useState(moneyText(initial))
  return {
    amount: parseMoney(text),
    field: { kind: 'money' as const, value: text, onValueChange: setText },
  }
}

export function PayDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const { amount, field } = useAmount(Math.max(0, -order.balance))
  const expected = expectedGateway(order)
  const [gateway, setGateway] = useState<Gateway>(
    gateways.find((known) => known === expected) ?? 'cash',
  )
  const pay = useMutation(orderActions.pay(order.id))
  return (
    <FormDialog
      title={m.orders_record_payment()}
      submitLabel={m.orders_record_payment()}
      needsPerson
      pending={pay.isPending}
      error={pay.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        pay.mutate(
          { key, amount, gateway },
          closeWith(onClose, m.orders_recorded_payment_of({ amount: formatMoney(amount) })),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">{m.orders_for_money_you_have_received()}</p>
      <NumberField
        label={m.amount()}
        hint={m.orders_amount_still_to_collect({ amount: formatMoney(-order.balance) })}
        {...field}
      />
      <ChoiceField
        label={m.paid_by()}
        options={gateways}
        labels={gatewayLabels}
        value={gateway}
        onValueChange={(next) => next && setGateway(next)}
      />
    </FormDialog>
  )
}

export function ShipDialog({
  order,
  shipment,
  onClose,
}: DialogProps & { shipment: Order['fulfillmentOrders'][number] }) {
  const key = useOnceKey()
  const quantities = useQuantities(
    shipment.lines
      .filter(({ remaining }) => remaining > 0)
      .map((line) => ({
        key: line.id,
        label: lineName(order, line.lineId),
        max: line.remaining,
        sku: order.lines.find(({ id }) => id === line.lineId)?.sku,
      })),
    'all',
  )
  const ship = useMutation(orderActions.ship(order.id))
  const delivered = shipment.deliveryMethod === 'shipping'
  const items = quantities.picked.map(({ row, quantity }) => ({
    fulfillmentOrderLineId: row.key,
    quantity,
  }))
  const carrier = useCarrier({
    order,
    locationId: delivered ? shipment.locationId : null,
    contents: { fulfillmentOrderId: shipment.id, items },
    lines: quantities.picked.map(({ row, quantity }) => ({
      lineId: shipment.lines.find(({ id }) => id === row.key)?.lineId,
      quantity,
    })),
    initial: { carrier: lastCarrier(), trackingNumber: '' },
    onClose,
    onTracking: (tracking) =>
      ship.mutate(
        { key, fulfillmentOrderId: shipment.id, items, ...tracking },
        {
          onSuccess: () => {
            if (delivered) rememberCarrier(tracking.carrier)
            onClose()
            toast.success(delivered ? m.orders_marked_as_shipped() : m.orders_marked_as_done())
          },
        },
      ),
  })
  return (
    <FormDialog
      title={
        delivered
          ? m.orders_ship_from({ location: shipment.location })
          : shipment.deliveryMethod === 'pickup'
            ? m.orders_hand_over_at({ location: shipment.location })
            : m.orders_give_to_customer()
      }
      submitLabel={
        // Less than everything has to stand out: it's what a mistake looks like too.
        quantities.counting && quantities.count < quantities.total
          ? m.orders_ship_of_items({
              count: counted(quantities.count),
              total: counted(quantities.total),
            })
          : carrier.booking
            ? m.carrier_make_waybill({ carrier: carrier.booking })
            : delivered
              ? m.orders_mark_as_shipped()
              : m.orders_mark_as_done()
      }
      wide
      pending={ship.isPending || carrier.pending}
      error={carrier.booking ? carrier.error : ship.error}
      disabled={items.length === 0 || carrier.blocked}
      onSubmit={carrier.submit}
      onClose={onClose}
    >
      <ScanField quantities={quantities} />
      <Quantities quantities={quantities} />
      {delivered && carrier.fields}
    </FormDialog>
  )
}

export function AddDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const [variant, setVariant] = useState<VariantRow | null>(null)
  const [text, setText] = useState('1')
  const quantity = Number(text)
  const valid = Number.isInteger(quantity) && quantity > 0 && quantity <= 100_000
  const add = useMutation(orderActions.addItem(order.id))
  return (
    <FormDialog
      title={m.add_products()}
      submitLabel={m.add_products()}
      wide
      pending={add.isPending}
      error={add.error}
      disabled={!variant || !valid}
      onSubmit={() =>
        variant &&
        add.mutate(
          { key, variantId: variant.id, quantity },
          closeWith(onClose, m.orders_added_products()),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">{m.orders_at_this_customers_prices_today()}</p>
      {variant ? (
        <PickedList
          items={[variant]}
          option={({ id, productTitle, title }) => ({
            key: String(id),
            label: variantName(productTitle, title),
          })}
          onRemove={() => setVariant(null)}
        />
      ) : (
        <VariantPicker label={m.product()} channelId={order.channelId} onPick={setVariant} />
      )}
      <NumberField
        label={m.quantity()}
        value={text}
        onValueChange={setText}
        error={valid ? undefined : m.enter_quantity()}
      />
    </FormDialog>
  )
}

export function TrackingDialog({
  order,
  parcel,
  onClose,
}: DialogProps & { parcel: Order['fulfillments'][number] }) {
  const save = useMutation(updateTracking(order.id, parcel.id))
  const [first] = parcel.lines
  const from = order.fulfillmentOrders.find(({ lines }) =>
    lines.some(({ id }) => id === first.fulfillmentOrderLineId),
  )
  const carrier = useCarrier({
    order,
    // Carriers only take what hasn't arrived yet.
    locationId: (parcel.deliveryStatus === 'in_transit' && from?.locationId) || null,
    contents: { fulfillmentId: parcel.id },
    lines: parcel.lines,
    initial: { carrier: parcel.carrier ?? '', trackingNumber: parcel.trackingNumber ?? '' },
    onClose,
    onTracking: (tracking) => save.mutate(tracking, closeWith(onClose, m.orders_saved_tracking())),
  })
  return (
    <FormDialog
      title={m.orders_tracking_of({ name: parcel.name })}
      submitLabel={
        carrier.booking ? m.carrier_make_waybill({ carrier: carrier.booking }) : m.save()
      }
      wide
      pending={save.isPending || carrier.pending}
      error={carrier.booking ? carrier.error : save.error}
      disabled={carrier.blocked}
      onSubmit={carrier.submit}
      onClose={onClose}
    >
      {carrier.fields}
    </FormDialog>
  )
}

export function ApproveDialog({
  order,
  record,
  onClose,
}: DialogProps & { record: Order['returns'][number] }) {
  const { amount, field } = useAmount(record.shippingFee)
  const approve = useMutation(orderActions.approveReturn(order.id, record.id))
  return (
    <FormDialog
      title={m.orders_approve_name({ name: record.name })}
      submitLabel={m.orders_approve()}
      pending={approve.isPending}
      error={approve.error}
      disabled={Number.isNaN(amount)}
      onSubmit={() =>
        approve.mutate(
          { shippingFee: amount },
          closeWith(onClose, m.orders_approved_name({ name: record.name })),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {record.exchange.length > 0
          ? m.orders_new_items_are_kept()
          : m.orders_when_items_arrive_press_receive()}
        {record.online && ` ${m.orders_customers_can_see_return()}`}
      </p>
      <NumberField
        label={m.orders_return_postage_customer_pays()}
        hint={m.orders_taken_off_refund()}
        {...field}
      />
    </FormDialog>
  )
}

export function DeclineDialog({
  order,
  record,
  onClose,
}: DialogProps & { record: Order['returns'][number] }) {
  const [reason, setReason] = useState('')
  const decline = useMutation(orderActions.declineReturn(order.id, record.id))
  return (
    <FormDialog
      title={m.orders_decline_name({ name: record.name })}
      submitLabel={m.decline()}
      danger
      pending={decline.isPending}
      error={decline.error}
      onSubmit={() =>
        decline.mutate(
          { reason: reason.trim() },
          closeWith(onClose, m.orders_declined_name({ name: record.name })),
        )
      }
      onClose={onClose}
    >
      <TextField
        label={m.reason()}
        maxLength={500}
        hint={
          record.online
            ? m.orders_customers_can_read_this_reason()
            : m.orders_only_for_your_own_records()
        }
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  )
}

/** Whether the customer gets an email about what is done here. */
function useEmailed(order: Order) {
  const { data: on } = useQuery(emailsQuery)
  return Boolean(on && order.email)
}

/** Why products leave an order, and whether they go back into stock. */
function useRemoval(emailed = false) {
  const [reason, setReason] = useState<CancelReason>('customer')
  const [restock, setRestock] = useState(true)
  return {
    removal: { reason, restock },
    removalFields: (
      <>
        <ChoiceField
          label={m.reason()}
          hint={
            emailed
              ? toldReasons.includes(reason)
                ? m.orders_email_gives_this_reason()
                : m.orders_email_leaves_out_this_reason()
              : undefined
          }
          options={cancelReasons}
          labels={cancelReasonLabels}
          value={reason}
          onValueChange={(next) => next && setReason(next)}
        />
        <CheckboxField
          label={m.orders_put_products_back_in_stock()}
          hint={m.orders_turn_this_off_if_theyre()}
          checked={restock}
          onCheckedChange={setRestock}
        />
      </>
    ),
  }
}

export function RemoveDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const quantities = useQuantities(
    order.fulfillmentOrders
      .flatMap(({ lines }) => lines)
      .filter(({ remaining }) => remaining > 0)
      .map((line) => ({
        key: line.id,
        label: lineName(order, line.lineId),
        max: line.remaining,
      })),
    'none',
  )
  const { removal, removalFields } = useRemoval()
  const remove = useMutation(orderActions.removeItems(order.id))
  return (
    <FormDialog
      title={m.orders_remove_products()}
      submitLabel={m.orders_remove_products()}
      danger
      wide
      pending={remove.isPending}
      error={remove.error}
      disabled={quantities.picked.length === 0}
      onSubmit={() =>
        remove.mutate(
          {
            key,
            items: quantities.picked.map(({ row, quantity }) => ({
              fulfillmentOrderLineId: row.key,
              quantity,
            })),
            ...removal,
          },
          closeWith(onClose, m.orders_removed_products()),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {m.orders_only_products_that_havent_shipped()}
      </p>
      <Quantities quantities={quantities} />
      {removalFields}
    </FormDialog>
  )
}

export function CancelDialog({ order, onClose }: DialogProps) {
  const online = useOnlineMoney(order)
  const { removal, removalFields } = useRemoval(useEmailed(order))
  const cancel = useMutation(orderActions.cancel(order.id))
  return (
    <FormDialog
      title={m.orders_cancel_order_number({ number: order.number })}
      submitLabel={m.orders_cancel_order()}
      danger
      pending={cancel.isPending}
      error={cancel.error}
      onSubmit={() =>
        cancel.mutate(
          removal,
          closeWith(onClose, m.orders_cancelled_order({ number: order.number })),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {online
          ? `${m.orders_customer_has_paid_through({ gateway: online.gateway })} `
          : order.paid > order.refunded && `${m.orders_customer_has_already_paid()} `}
        {m.this_cant_be_undone()}
      </p>
      {removalFields}
    </FormDialog>
  )
}

/** Money that the shop's gateway can give back. Undefined if there is none. */
export function useOnlineMoney(order: Order) {
  const used = useGateway()
  const amount = used ? paidThrough(order, used.id) : 0
  if (!used || amount <= 0) return undefined
  const gateway = used.test ? m.orders_test_gateway() : used.name
  return { gateway, amount, mixed: amount < order.paid - order.refunded }
}

export function RefundDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const owed = Math.max(0, order.balance)
  const { amount, field } = useAmount(owed)
  const [settle, setSettle] = useState(false)
  const [reason, setReason] = useState('')
  const refund = useMutation(orderActions.refund(order.id))
  const online = useOnlineMoney(order)
  const [outside, setOutside] = useState(false)
  const emailed = useEmailed(order)
  const through = online && !outside
  const less = amount > 0 && amount < owed
  return (
    <FormDialog
      title={online ? m.refund() : m.orders_record_refund()}
      submitLabel={
        through ? m.orders_refund_through({ gateway: online.gateway }) : m.orders_record_refund()
      }
      needsPerson
      pending={refund.isPending}
      error={refund.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        refund.mutate(
          {
            key,
            amount,
            keepOwing: less && !settle,
            reason: reason.trim(),
            refundOutside: outside,
          },
          closeWith(
            onClose,
            through
              ? m.orders_refunded_to_customer({ amount: formatMoney(amount) })
              : m.orders_recorded_refund_of({ amount: formatMoney(amount) }),
          ),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {through
          ? m.orders_sends_money_back_as_soon({ gateway: online.gateway })
          : m.orders_for_money_you_have_given()}
        {through &&
          online.mixed &&
          ` ${m.orders_customer_paid_through({ amount: formatMoney(online.amount), gateway: online.gateway })}`}
      </p>
      <TextField
        label={m.amount()}
        hint={
          owed > 0
            ? m.orders_you_need_to_refund({ amount: formatMoney(owed) })
            : m.orders_you_dont_owe_customer_anything()
        }
        {...field}
      />
      {online && (
        <CheckboxField
          label={m.orders_i_have_given_it_back()}
          hint={m.orders_for_example_in_cash({ gateway: online.gateway })}
          checked={outside}
          onCheckedChange={setOutside}
        />
      )}
      {less && (
        <CheckboxField
          label={m.orders_dont_refund_other({ amount: formatMoney(owed - amount) })}
          checked={settle}
          onCheckedChange={setSettle}
        />
      )}
      <TextField
        label={m.reason()}
        hint={emailed ? m.orders_email_has_amount_only() : m.orders_only_for_your_own_records()}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  )
}
