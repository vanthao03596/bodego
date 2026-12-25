import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import type { ReactNode } from 'react'

import { FormDialog } from '../../components/form-dialog'
import { CheckboxField, ChoiceField, SelectField, TextField } from '../../components/form-fields'
import { inputStyles } from '../../components/styles'
import { toast } from '../../components/toaster'
import { formatCount } from '../../lib/format'
import { formatMoney, moneyText, parseMoney } from '../../lib/money'
import { cn } from '../../lib/utils'
import { allLocationsQuery } from '../inventory/api'
import { variantName } from '../products/model'
import { orderActions } from './api'
import {
  cancelReasonLabels,
  cancelReasons,
  gatewayLabels,
  gateways,
  returnReasonLabels,
  returnReasons,
} from './model'
import type { CancelReason, Gateway, Order, ReturnReason } from './model'

/*
 * One dialog per thing that can be done to an order. They only collect the
 * input: what's allowed is decided by the API, whose message shows in the dialog.
 */

interface DialogProps {
  order: Order
  onClose: () => void
}

const useOnceKey = () => useState(() => crypto.randomUUID())[0]

/** Closes the dialog and says what happened. */
const finish = (onClose: () => void, message: string) => ({
  onSuccess: () => {
    onClose()
    toast.success(message)
  },
})

export function lineName(order: Order, lineId: number) {
  const line = order.lines.find(({ id }) => id === lineId)
  return line ? variantName(line.title, line.variantTitle) : 'Product'
}

interface QuantityRow {
  key: number
  label: string
  max: number
}

/** How many of each product, as text while typing. Starts with `initial` of each. */
function useQuantities(rows: ReadonlyArray<QuantityRow>, initial: 'all' | 'none') {
  const [texts, setTexts] = useState<Record<number, string>>({})
  const of = (row: QuantityRow) => texts[row.key] ?? (initial === 'all' ? String(row.max) : '0')
  const chosen = rows.map((row) => ({ row, quantity: Number(of(row) || '0') }))
  const valid = chosen.every(
    ({ row, quantity }) => Number.isInteger(quantity) && quantity >= 0 && quantity <= row.max,
  )
  return {
    rows,
    of,
    set: (key: number, text: string) => setTexts((prev) => ({ ...prev, [key]: text })),
    /** The rows with a quantity above zero, or none while something is wrong. */
    picked: valid ? chosen.filter(({ quantity }) => quantity > 0) : [],
  }
}

function Quantities({
  quantities,
  children,
}: {
  quantities: ReturnType<typeof useQuantities>
  /** More fields for a row that's chosen. */
  children?: (row: QuantityRow) => ReactNode
}) {
  const id = useId()
  return (
    <ul className="grid gap-3">
      {quantities.rows.map((row) => {
        const text = quantities.of(row)
        const quantity = Number(text || '0')
        const wrong = !Number.isInteger(quantity) || quantity < 0 || quantity > row.max
        return (
          <li key={row.key} className="grid gap-2">
            <div className="flex items-center justify-between gap-3 text-sm">
              <label htmlFor={`${id}-${row.key}`} className="min-w-0">
                {row.label}
              </label>
              <span className="flex shrink-0 items-center gap-2">
                <input
                  id={`${id}-${row.key}`}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-invalid={wrong || undefined}
                  value={text}
                  onChange={(event) => quantities.set(row.key, event.target.value)}
                  onFocus={(event) => event.target.select()}
                  className={cn(inputStyles, 'w-16 text-right aria-invalid:border-red-500')}
                />
                <span className="w-12 text-gray-500 dark:text-gray-400">
                  of {formatCount(row.max)}
                </span>
              </span>
            </div>
            {!wrong && quantity > 0 && children?.(row)}
          </li>
        )
      })}
    </ul>
  )
}

/** An amount with its text and value; `amount` is NaN while it isn't one. */
function useAmount(initial: number) {
  const [text, setText] = useState(moneyText(initial))
  return {
    amount: parseMoney(text),
    field: {
      inputMode: 'numeric' as const,
      autoComplete: 'off',
      value: text,
      onChange: (event: { target: { value: string } }) => setText(event.target.value),
    },
  }
}

export function PayDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const { amount, field } = useAmount(Math.max(0, -order.balance))
  const expected = order.transactions.find(({ status }) => status === 'pending')?.gateway
  const [gateway, setGateway] = useState<Gateway>(
    gateways.find((known) => known === expected) ?? 'cash',
  )
  const pay = useMutation(orderActions.pay(order.id))
  return (
    <FormDialog
      title="Record a payment"
      submitLabel="Record payment"
      pending={pay.isPending}
      error={pay.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        pay.mutate(
          { key, amount, gateway },
          finish(onClose, `Recorded a payment of ${formatMoney(amount)}.`),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        For money you received outside this system. It doesn't charge anyone.
      </p>
      <TextField
        label="Amount"
        hint={`${formatMoney(-order.balance)} is still to be paid.`}
        {...field}
      />
      <ChoiceField
        label="Paid by"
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
      })),
    'all',
  )
  const [carrier, setCarrier] = useState('')
  const [trackingNumber, setTrackingNumber] = useState('')
  const ship = useMutation(orderActions.ship(order.id))
  const delivered = shipment.deliveryMethod === 'shipping'
  return (
    <FormDialog
      title={delivered ? `Ship from ${shipment.location}` : 'Hand over'}
      submitLabel={delivered ? 'Mark as shipped' : 'Mark as done'}
      wide
      pending={ship.isPending}
      error={ship.error}
      disabled={quantities.picked.length === 0}
      onSubmit={() =>
        ship.mutate(
          {
            key,
            fulfillmentOrderId: shipment.id,
            items: quantities.picked.map(({ row, quantity }) => ({
              fulfillmentOrderLineId: row.key,
              quantity,
            })),
            carrier: carrier.trim(),
            trackingNumber: trackingNumber.trim(),
          },
          finish(onClose, delivered ? 'Marked as shipped.' : 'Marked as done.'),
        )
      }
      onClose={onClose}
    >
      <Quantities quantities={quantities} />
      {delivered && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Carrier"
            maxLength={100}
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
          />
          <TextField
            label="Tracking number"
            autoComplete="off"
            maxLength={100}
            value={trackingNumber}
            onChange={(event) => setTrackingNumber(event.target.value)}
          />
        </div>
      )}
    </FormDialog>
  )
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
  const [restock, setRestock] = useState(true)
  const [reason, setReason] = useState<CancelReason>('customer')
  const remove = useMutation(orderActions.removeItems(order.id))
  return (
    <FormDialog
      title="Remove items"
      submitLabel="Remove items"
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
            restock,
            reason,
          },
          finish(onClose, 'Removed the items.'),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Only items that haven't shipped. The total goes down with them; if the customer already
        paid, you'll owe them the difference.
      </p>
      <Quantities quantities={quantities} />
      <ChoiceField
        label="Reason"
        options={cancelReasons}
        labels={cancelReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
      <RestockField checked={restock} onChange={setRestock} />
    </FormDialog>
  )
}

function RestockField({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <CheckboxField
      label="Put the items back in stock"
      hint="Leave it off if they're damaged or lost."
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  )
}

export function CancelDialog({ order, onClose }: DialogProps) {
  const [restock, setRestock] = useState(true)
  const [reason, setReason] = useState<CancelReason>('customer')
  const cancel = useMutation(orderActions.cancel(order.id))
  return (
    <FormDialog
      title={`Cancel order ${order.number}?`}
      submitLabel="Cancel order"
      danger
      pending={cancel.isPending}
      error={cancel.error}
      onSubmit={() =>
        cancel.mutate({ reason, restock }, finish(onClose, `Cancelled ${order.number}.`))
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {order.paid > order.refunded
          ? "The customer already paid. Give the money back separately, then record it with Refund. This can't be undone."
          : "This can't be undone."}
      </p>
      <ChoiceField
        label="Reason"
        options={cancelReasons}
        labels={cancelReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
      <RestockField checked={restock} onChange={setRestock} />
    </FormDialog>
  )
}

export function RefundDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const owed = Math.max(0, order.balance)
  const { amount, field } = useAmount(owed)
  const [settle, setSettle] = useState(false)
  const [reason, setReason] = useState('')
  const refund = useMutation(orderActions.refund(order.id))
  const less = amount > 0 && amount < owed
  return (
    <FormDialog
      title="Record a refund"
      submitLabel="Record refund"
      pending={refund.isPending}
      error={refund.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        refund.mutate(
          { key, amount, keepOwing: less && !settle, reason: reason.trim() },
          finish(onClose, `Recorded a refund of ${formatMoney(amount)}.`),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        For money you gave back outside this system. It doesn't send any money.
      </p>
      <TextField
        label="Amount"
        hint={
          owed > 0
            ? `You owe the customer ${formatMoney(owed)}.`
            : "You don't owe the customer anything. This would be a gesture of goodwill."
        }
        {...field}
      />
      {less && (
        <CheckboxField
          label={`Don't owe the other ${formatMoney(owed - amount)} any more`}
          checked={settle}
          onChange={(event) => setSettle(event.target.checked)}
        />
      )}
      <TextField
        label="Reason"
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  )
}

export function ReturnDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  // The same product can be in several parcels, so every parcel has its own rows.
  const parcels = order.fulfillments.flatMap((parcel) =>
    parcel.lines.filter(({ returnable }) => returnable > 0).map((line) => ({ parcel, line })),
  )
  const quantities = useQuantities(
    parcels.map(({ parcel, line }, index) => ({
      key: index,
      label: `${lineName(order, line.lineId)} (${parcel.name})`,
      max: line.returnable,
    })),
    'none',
  )
  const [reasons, setReasons] = useState<Record<number, ReturnReason>>({})
  const [notes, setNotes] = useState<Record<number, string>>({})
  const reasonOf = (row: number) => reasons[row] ?? 'too_small'
  const fee = useAmount(0)
  const start = useMutation(orderActions.startReturn(order.id))
  return (
    <FormDialog
      title="Start a return"
      submitLabel="Start return"
      wide
      pending={start.isPending}
      error={start.error}
      disabled={quantities.picked.length === 0 || Number.isNaN(fee.amount)}
      onSubmit={() =>
        start.mutate(
          {
            key,
            items: quantities.picked.map(({ row, quantity }) => ({
              fulfillmentId: parcels[row.key].parcel.id,
              fulfillmentOrderLineId: parcels[row.key].line.fulfillmentOrderLineId,
              quantity,
              reason: reasonOf(row.key),
              note: notes[row.key]?.trim() ?? '',
              restockingFee: 0,
            })),
            shippingFee: fee.amount,
          },
          finish(onClose, 'Started a return.'),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Stock and money don't change until you receive the items.
      </p>
      <Quantities quantities={quantities}>
        {(row) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <ChoiceField
              label="Reason"
              options={returnReasons}
              labels={returnReasonLabels}
              value={reasonOf(row.key)}
              onValueChange={(next) => next && setReasons((prev) => ({ ...prev, [row.key]: next }))}
            />
            <TextField
              label="Note"
              maxLength={500}
              value={notes[row.key] ?? ''}
              onChange={(event) => setNotes((prev) => ({ ...prev, [row.key]: event.target.value }))}
            />
          </div>
        )}
      </Quantities>
      <TextField
        label="Return shipping the customer pays"
        hint="Taken off what you give back."
        {...fee.field}
      />
    </FormDialog>
  )
}

export function ReceiveDialog({
  order,
  record,
  onClose,
}: DialogProps & { record: Order['returns'][number] }) {
  const key = useOnceKey()
  const { data: locations, error: locationsError } = useQuery(allLocationsQuery)
  const [chosen, setChosen] = useState<number>()
  const locationId = chosen ?? locations?.items[0]?.id
  const quantities = useQuantities(
    record.lines
      .filter(({ quantity, received }) => quantity > received)
      .map((line) => ({
        key: line.id,
        label: lineName(order, line.lineId),
        max: line.quantity - line.received,
      })),
    'all',
  )
  const [damaged, setDamaged] = useState<Record<number, boolean>>({})
  const receive = useMutation(orderActions.receive(order.id, record.id))
  return (
    <FormDialog
      title={`Receive ${record.name}`}
      submitLabel="Receive items"
      wide
      pending={receive.isPending}
      error={receive.error ?? locationsError}
      disabled={quantities.picked.length === 0 || locationId === undefined}
      onSubmit={() =>
        locationId !== undefined &&
        receive.mutate(
          {
            key,
            locationId,
            items: quantities.picked.map(({ row, quantity }) => ({
              returnLineId: row.key,
              quantity,
              restock: !damaged[row.key],
            })),
          },
          finish(onClose, 'Received the items.'),
        )
      }
      onClose={onClose}
    >
      <Quantities quantities={quantities}>
        {(row) => (
          <CheckboxField
            label="Put back in stock"
            checked={!damaged[row.key]}
            onChange={(event) =>
              setDamaged((prev) => ({ ...prev, [row.key]: !event.target.checked }))
            }
          />
        )}
      </Quantities>
      <SelectField
        label="Received at"
        value={locationId ?? ''}
        onChange={(event) => setChosen(Number(event.target.value))}
      >
        {locations?.items.map((location) => (
          <option key={location.id} value={location.id}>
            {location.name}
          </option>
        ))}
      </SelectField>
    </FormDialog>
  )
}
