import { keepPreviousData, skipToken, useMutation, useQuery } from '@tanstack/react-query'
import type { MutationStatus } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog, closeWith } from '../../../../components/form-dialog'
import {
  CheckboxField,
  ChoiceField,
  RecordField,
  SelectField,
  TextField,
} from '../../../../components/form-fields'
import { CloseIcon } from '../../../../components/icons'
import { NumberField } from '../../../../components/number-input'
import { Quantities, useQuantities } from '../../../../components/quantities'
import { Row } from '../../../../components/rows'
import { allLocationsQuery } from '../../../../features/inventory/api'
import { orderActions, receiptSettlement, returnSettlement } from '../../../../features/orders/api'
import type { Arrival, ExchangeItem, ReturnTerms } from '../../../../features/orders/api'
import { lineName } from '../../../../features/orders/draft'
import { returnReasonLabels, returnReasons } from '../../../../features/orders/model'
import type { Order, ReturnReason, Settlement } from '../../../../features/orders/model'
import { variantsOf } from '../../../../features/products/api'
import { variantName } from '../../../../features/products/model'
import type { VariantRow } from '../../../../features/products/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { VariantPicker, stockText } from '../../../../features/products/variant-picker'
import { useCan } from '../../../../lib/auth/auth'
import { formatDate } from '../../../../lib/format'
import { formatMoney, moneyText, parseMoney } from '../../../../lib/money'
import { useDebounced } from '../../../../lib/use-debounced'
import { useOnceKey } from '../../../../lib/use-once-key'
import { errorMessage } from '../../../../lib/utils'
import { useOnlineMoney } from './dialogs'
import type { DialogProps } from './dialogs'
import { m } from '../../../../lib/text'

type Return = Order['returns'][number]

/** The time to return something ends as the next day starts, so this is on the last day. */
const lastMoment = (until: string) => new Date(Date.parse(until) - 1).toISOString()

export function ReturnDialog({ order: latest, onClose }: DialogProps) {
  const key = useOnceKey()
  // As it was when this opened: with a parcel more or less, what's filled in would move to another row.
  const [order] = useState(latest)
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
  const [fees, setFees] = useState<Record<number, string>>({})
  const reasonOf = (row: number) => reasons[row] ?? 'too_small'
  const [fee, setFee] = useState(moneyText(0))
  const [requested, setRequested] = useState(false)

  const canExchange = useCan('products.view')
  const lineOf = (row: number) => order.lines.find(({ id }) => id === parcels[row].line.lineId)
  const productIds = [...new Set(parcels.map((_, row) => lineOf(row)?.productId ?? 0))].filter(
    Boolean,
  )
  const variants = useQuery({
    ...variantsOf(productIds),
    enabled: canExchange && productIds.length > 0,
  })
  /** The variant that each row is swapped for. None: the customer gets their money. */
  const [swaps, setSwaps] = useState<Record<number, string>>({})
  const [swapDiscounts, setSwapDiscounts] = useState<Record<number, string>>({})
  const others = useExchange([])

  const start = useMutation(orderActions.startReturn(order.id))
  const terms = returnTerms()
  const { settlement, error, settled } = useSettlement(terms, start.status, (body) =>
    returnSettlement(order.id, body),
  )
  const exchanging = terms !== null && terms.exchange.length > 0
  const [opened] = useState(() => Date.now())
  const overdue = quantities.picked
    .map(({ row }) => parcels[row.key].parcel.returnUntil)
    .find((until) => until !== null && Date.parse(until) <= opened)

  /** Null while something is missing or wrong. */
  function returnTerms(): ReturnTerms | null {
    const { picked } = quantities
    const items = picked.map(({ row, quantity }) => ({
      fulfillmentId: parcels[row.key].parcel.id,
      fulfillmentOrderLineId: parcels[row.key].line.fulfillmentOrderLineId,
      quantity,
      reason: reasonOf(row.key),
      note: notes[row.key]?.trim() ?? '',
      restockingFee: parseMoney(fees[row.key]?.trim() || '0'),
    }))
    const swapped = picked
      .filter(({ row }) => swaps[row.key])
      .map(({ row, quantity }) => ({
        variantId: Number(swaps[row.key]),
        quantity,
        discount: parseMoney(swapDiscounts[row.key]?.trim() || '0'),
      }))
    const shippingFee = parseMoney(fee.trim() || '0')
    const amounts = [
      shippingFee,
      ...items.map(({ restockingFee }) => restockingFee),
      ...swapped.map(({ discount }) => discount),
    ]
    if (items.length === 0 || others.value === null || amounts.some(Number.isNaN)) return null
    return { items, exchange: together([...swapped, ...others.value]), shippingFee }
  }

  return (
    <FormDialog
      title={m.orders_return_or_exchange()}
      submitLabel={
        requested
          ? m.orders_save_request()
          : exchanging
            ? m.orders_create_exchange()
            : m.orders_create_return()
      }
      wide
      pending={start.isPending}
      error={start.error}
      disabled={terms === null}
      onSubmit={() =>
        terms &&
        start.mutate(
          { key, ...terms, requested },
          closeWith(
            onClose,
            requested
              ? m.orders_recorded_request()
              : exchanging
                ? m.orders_created_exchange()
                : m.orders_created_return(),
          ),
        )
      }
      onClose={onClose}
    >
      {overdue && (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          {m.orders_time_to_return_this_parcel({ date: formatDate(lastMoment(overdue)) })}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{m.orders_new_items_are_kept_for_customer()}</p>
      <Quantities quantities={quantities}>
        {(row) => {
          const line = lineOf(row.key)
          const choices = (variants.data?.items ?? []).filter(
            ({ productId }) => productId === line?.productId,
          )
          return (
            <div className="grid gap-3 sm:grid-cols-2">
              <ChoiceField
                label={m.reason()}
                options={returnReasons}
                labels={returnReasonLabels}
                value={reasonOf(row.key)}
                onValueChange={(next) =>
                  next && setReasons((prev) => ({ ...prev, [row.key]: next }))
                }
              />
              <TextField
                label={m.note()}
                maxLength={500}
                value={notes[row.key] ?? ''}
                onChange={(event) =>
                  setNotes((prev) => ({ ...prev, [row.key]: event.target.value }))
                }
              />
              {canExchange && (
                <SelectField
                  label={m.orders_exchange_for()}
                  hint={variants.error ? errorMessage(variants.error) : undefined}
                  options={[
                    { value: '', label: m.orders_no_exchange_refund() },
                    ...choices.map((choice) => ({
                      value: String(choice.id),
                      label: `${swapName(choice, line)}${stockText(choice)}`,
                    })),
                  ]}
                  value={swaps[row.key] ?? ''}
                  onValueChange={(next) => setSwaps((prev) => ({ ...prev, [row.key]: next }))}
                />
              )}
              {canExchange && swaps[row.key] && (
                <NumberField
                  label={m.orders_extra_discount_on_new_items()}
                  placeholder="0"
                  kind="money"
                  hint={m.orders_for_example_when_shop_covers()}
                  value={swapDiscounts[row.key] ?? ''}
                  onValueChange={(next) =>
                    setSwapDiscounts((prev) => ({ ...prev, [row.key]: next }))
                  }
                />
              )}
              <NumberField
                label={m.orders_restocking_fee()}
                placeholder="0"
                kind="money"
                hint={m.orders_for_all_of_these_products()}
                value={fees[row.key] ?? ''}
                onValueChange={(next) => setFees((prev) => ({ ...prev, [row.key]: next }))}
              />
            </div>
          )
        }}
      </Quantities>
      {canExchange && quantities.picked.length > 0 && (
        <ExchangeList
          label={m.orders_exchange_for_another_product()}
          channelId={order.channelId}
          exchange={others}
        />
      )}
      <NumberField
        label={m.orders_return_postage_customer_pays()}
        hint={m.orders_taken_off_refund()}
        kind="money"
        value={fee}
        onValueChange={setFee}
      />
      <CheckboxField
        label={m.orders_only_request_for_now()}
        hint={m.orders_staff_approve_or_decline()}
        checked={requested}
        onCheckedChange={setRequested}
      />
      {terms && (
        <SettlementRows
          title={m.orders_once_everything_is_back()}
          settlement={settlement}
          error={error}
          settled={settled}
        />
      )}
    </FormDialog>
  )
}

/** A variant, to someone who is sending back `line`. */
function swapName({ title }: VariantRow, line: Order['lines'][number] | undefined) {
  if (title === 'Default Title') return m.orders_another_of_same()
  return title === line?.variantTitle ? m.orders_title_same({ title }) : title
}

/** The API prices each variant once. */
function together(items: ReadonlyArray<ExchangeItem>) {
  const byVariant = new Map<number, ExchangeItem>()
  for (const item of items) {
    const known = byVariant.get(item.variantId)
    byVariant.set(item.variantId, {
      variantId: item.variantId,
      quantity: item.quantity + (known?.quantity ?? 0),
      discount: item.discount + (known?.discount ?? 0),
    })
  }
  return [...byVariant.values()]
}

/** Products that the customer gets, as text while typing. */
interface Wanted {
  variantId: number
  label: string
  detail: string
  imageId: string | null
  quantity: string
  discount: string
}

function useExchange(initial: Array<Wanted>) {
  const [items, setItems] = useState(initial)
  const parsed = items.map(({ variantId, quantity, discount }) => ({
    variantId,
    quantity: Number(quantity || NaN),
    discount: parseMoney(discount.trim() || '0'),
  }))
  const fits = ({ quantity, discount }: ExchangeItem) =>
    Number.isInteger(quantity) && quantity > 0 && quantity <= 100_000 && !Number.isNaN(discount)
  return {
    items,
    add: (item: Wanted) => setItems((prev) => [...prev, item]),
    remove: (variantId: number) =>
      setItems((prev) => prev.filter((item) => item.variantId !== variantId)),
    change: (variantId: number, change: Partial<Wanted>) =>
      setItems((prev) =>
        prev.map((item) => (item.variantId === variantId ? { ...item, ...change } : item)),
      ),
    /** Null while something is wrong. */
    value: parsed.every(fits) ? parsed : null,
  }
}

function ExchangeList({
  label,
  channelId,
  exchange,
}: {
  label: string
  channelId: number | null
  exchange: ReturnType<typeof useExchange>
}) {
  return (
    <div className="grid gap-3">
      {exchange.items.length > 0 && (
        <ul className="grid gap-3">
          {exchange.items.map(({ variantId, label: name, detail, imageId, quantity, discount }) => (
            <li key={variantId} className="grid gap-3 rounded-md bg-muted p-3">
              <div className="flex items-center gap-3">
                <Thumbnail imageId={imageId} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{name}</p>
                  {detail && <p className="text-muted-foreground">{detail}</p>}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={m.remove_name({ name })}
                  onClick={() => exchange.remove(variantId)}
                >
                  <CloseIcon />
                </Button>
              </div>
              <div role="group" aria-label={name} className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  label={m.quantity()}
                  error={Number(quantity) > 0 ? undefined : m.enter_quantity()}
                  value={quantity}
                  onValueChange={(next) => exchange.change(variantId, { quantity: next })}
                />
                <NumberField
                  label={m.orders_extra_discount()}
                  placeholder="0"
                  kind="money"
                  value={discount}
                  onValueChange={(next) => exchange.change(variantId, { discount: next })}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <VariantPicker
        label={label}
        channelId={channelId}
        exclude={exchange.items.map(({ variantId }) => String(variantId))}
        onPick={(found) =>
          exchange.add({
            variantId: found.id,
            label: variantName(found.productTitle, found.title),
            detail: `${formatMoney(found.price)}${stockText(found)}`,
            imageId: found.imageId,
            quantity: '1',
            discount: '',
          })
        }
      />
    </div>
  )
}

/** Changes what the customer gets for a return that's there already. */
export function ExchangeDialog({
  order,
  record,
  onClose,
}: DialogProps & {
  record: Return
}) {
  const exchange = useExchange(currentExchange(record))
  const save = useMutation(orderActions.changeExchange(order.id, record.id))
  const { value } = exchange
  return (
    <FormDialog
      title={m.orders_new_items_of({ name: record.name })}
      submitLabel={m.save()}
      wide
      pending={save.isPending}
      error={save.error}
      disabled={value === null}
      onSubmit={() =>
        value && save.mutate({ items: value }, closeWith(onClose, m.orders_saved_new_items()))
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {m.orders_same_product_keeps_price_customer()}
      </p>
      <ExchangeList label={m.add_products()} channelId={order.channelId} exchange={exchange} />
    </FormDialog>
  )
}

/** A variant can be on two lines: as many as come back at the price they paid, and the rest. */
function currentExchange({ exchange }: Return) {
  const byVariant = new Map<number, Wanted>()
  for (const line of exchange) {
    if (line.variantId === null) continue
    const known = byVariant.get(line.variantId)
    byVariant.set(line.variantId, {
      variantId: line.variantId,
      label: variantName(line.title, line.variantTitle),
      detail: '',
      imageId: line.imageId,
      quantity: String(line.quantity + Number(known?.quantity ?? 0)),
      discount: moneyText(line.extraDiscount + parseMoney(known?.discount || '0')),
    })
  }
  return [...byVariant.values()]
}

export function ReceiveDialog({ order, record, onClose }: DialogProps & { record: Return }) {
  const key = useOnceKey()
  const { data: locations, error: locationsError } = useQuery(allLocationsQuery)
  const [chosen, setChosen] = useState<number>()
  const waiting = record.lines.filter(({ quantity, received }) => quantity > received)
  // Most products go back to where they came from.
  const sentFrom = order.fulfillmentOrders.find(({ lines }) =>
    lines.some(({ id }) => id === waiting[0]?.fulfillmentOrderLineId),
  )?.locationId
  const known = locations?.items ?? []
  const locationId = chosen ?? (known.find(({ id }) => id === sentFrom) ?? known[0])?.id
  const quantities = useQuantities(
    waiting.map((line) => ({
      key: line.id,
      label: lineName(order, line.lineId),
      max: line.quantity - line.received,
    })),
    'all',
  )
  const [damaged, setDamaged] = useState<Record<number, boolean>>({})
  const [sendFirst, setSendFirst] = useState(false)
  const held = record.exchange.length > 0 && record.exchangeSentAt === null
  const partly = quantities.picked.length > 0 && quantities.count < quantities.total

  const arrival: Arrival | null =
    locationId === undefined || quantities.picked.length === 0
      ? null
      : {
          locationId,
          items: quantities.picked.map(({ row, quantity }) => ({
            returnLineId: row.key,
            quantity,
            restock: !damaged[row.key],
          })),
          sendExchange: held && partly && sendFirst,
        }
  const receive = useMutation(orderActions.receive(order.id, record.id))
  const { settlement, error, settled } = useSettlement(arrival, receive.status, (body) =>
    receiptSettlement(order.id, record.id, body),
  )
  const canRefund = useCan('orders.refund')
  /** What staff said they gave back. It has to be said again for another amount. */
  const [given, setGiven] = useState(0)
  const owed = settlement?.balance ?? 0
  const online = useOnlineMoney(order)
  const refund = canRefund && owed > 0 && given === owed ? owed : 0

  return (
    <FormDialog
      title={m.orders_receive_items_of({ name: record.name })}
      submitLabel={
        refund === 0
          ? m.receive()
          : online
            ? m.orders_receive_and_refund()
            : m.orders_receive_and_record_refund()
      }
      wide
      needsPerson={refund > 0}
      pending={receive.isPending}
      error={receive.error ?? locationsError}
      disabled={arrival === null || (refund > 0 && !settled)}
      onSubmit={() =>
        arrival &&
        receive.mutate(
          { key, ...arrival, refund },
          closeWith(
            onClose,
            held && (!partly || sendFirst)
              ? m.orders_received_items_new_ones_are_ready()
              : m.orders_received_items(),
          ),
        )
      }
      onClose={onClose}
    >
      <Quantities quantities={quantities}>
        {(row) => (
          <CheckboxField
            label={m.orders_put_back_in_stock()}
            checked={!damaged[row.key]}
            onCheckedChange={(good) => setDamaged((prev) => ({ ...prev, [row.key]: !good }))}
          />
        )}
      </Quantities>
      <RecordField
        label={m.orders_received_at()}
        options={known}
        value={locationId}
        onValueChange={(id) => id !== null && setChosen(id)}
      />
      {held && partly && (
        <CheckboxField
          label={m.orders_send_new_items_now()}
          hint={m.orders_if_this_is_off_new()}
          checked={sendFirst}
          onCheckedChange={setSendFirst}
        />
      )}
      {arrival && (
        <SettlementRows
          title={m.orders_after_receiving()}
          settlement={settlement}
          error={error}
          settled={settled}
        />
      )}
      {canRefund && arrival && owed > 0 && (
        <CheckboxField
          label={
            online
              ? m.orders_refund_amount_through_gateway({
                  amount: formatMoney(owed),
                  gateway: online.gateway,
                })
              : m.orders_given_back_to_customer({ amount: formatMoney(owed) })
          }
          hint={
            online
              ? m.orders_sends_money_back_as_soon_as_you_press({ gateway: online.gateway })
              : m.orders_also_records_money()
          }
          checked={refund > 0}
          onCheckedChange={(checked) => setGiven(checked ? owed : 0)}
        />
      )}
    </FormDialog>
  )
}

/** Asks the API what `body` does to the money, once the typing stops. */
function useSettlement<T extends object>(
  body: T | null,
  /** Of the mutation that does it. */
  status: MutationStatus,
  query: (body: T) => ReturnType<typeof returnSettlement>,
) {
  const text = body && JSON.stringify(body)
  const settledText = useDebounced(text)
  const { data, error, isFetching, isPlaceholderData } = useQuery({
    ...(settledText === null
      ? { queryKey: ['settlement'], queryFn: skipToken }
      : query(JSON.parse(settledText) as T)),
    // Once it's done to the order, it can't be worked out again.
    enabled: status === 'idle' || status === 'error',
    placeholderData: keepPreviousData,
  })
  return {
    settlement: data,
    error,
    /** Whether it's about what's on screen now. */
    settled: text === settledText && !isFetching && !isPlaceholderData,
  }
}

function SettlementRows({
  title,
  settlement,
  error,
  settled,
}: {
  title: string
  settlement: Settlement | undefined
  error: Error | null
  settled: boolean
}) {
  return (
    <section className="grid gap-2 rounded-md bg-muted p-3 text-sm">
      <h3 className="font-medium">{title}</h3>
      {error && settled ? (
        <p role="alert" className="text-danger">
          {errorMessage(error)}
        </p>
      ) : settlement ? (
        <Amounts {...settlement} busy={!settled} />
      ) : (
        <p className="text-muted-foreground">{m.orders_working_out_amounts()}</p>
      )}
    </section>
  )
}

/** From the customer's side: what they get is above zero. */
function Amounts({
  returned,
  fees,
  exchanged,
  expected,
  balance,
  busy,
}: Settlement & { busy: boolean }) {
  // What was open on the order before all this.
  const before = balance - expected - returned + fees + exchanged
  return (
    <dl aria-busy={busy} className="grid gap-2">
      <Row label={m.returned_items()} value={formatMoney(returned)} />
      {fees > 0 && <Row label={m.fees()} value={formatMoney(-fees)} />}
      {exchanged > 0 && <Row label={m.orders_new_items()} value={formatMoney(-exchanged)} />}
      {expected > 0 && (
        <Row label={m.orders_items_still_to_come_back()} value={formatMoney(expected)} />
      )}
      {before !== 0 && (
        <Row
          label={
            before > 0
              ? m.orders_owed_to_customer_from_before()
              : m.orders_owed_by_customer_from_before()
          }
          value={formatMoney(before)}
        />
      )}
      <div className="border-t border-divider" />
      <Row
        strong
        label={
          balance > 0
            ? m.orders_to_refund_to_customer()
            : balance < 0
              ? m.orders_customer_pays()
              : m.orders_nobody_has_to_pay()
        }
        value={balance === 0 ? '' : formatMoney(Math.abs(balance))}
      />
    </dl>
  )
}
