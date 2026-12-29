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
import { SearchPicker } from '../../../../components/search-picker'
import { Swatch } from '../../../../features/colors/swatch'
import { allLocationsQuery } from '../../../../features/inventory/api'
import { orderActions, receiptSettlement, returnSettlement } from '../../../../features/orders/api'
import type { Arrival, ExchangeItem, ReturnTerms } from '../../../../features/orders/api'
import { lineName } from '../../../../features/orders/draft'
import { returnReasonLabels, returnReasons } from '../../../../features/orders/model'
import type { Order, ReturnReason, Settlement } from '../../../../features/orders/model'
import { variantSearch, variantsOf } from '../../../../features/products/api'
import { variantName } from '../../../../features/products/model'
import type { VariantRow } from '../../../../features/products/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { useCan } from '../../../../lib/auth/auth'
import { formatCount, formatDate } from '../../../../lib/format'
import { formatMoney, moneyText, parseMoney } from '../../../../lib/money'
import { useDebounced } from '../../../../lib/use-debounced'
import { useOnceKey } from '../../../../lib/use-once-key'
import { errorMessage } from '../../../../lib/utils'
import { useOnlineMoney } from './dialogs'
import type { DialogProps } from './dialogs'
import { Row } from './rows'
import { t } from '../../../../lib/text'

type Return = Order['returns'][number]

const stockText = ({ tracked, available }: VariantRow) =>
  !tracked
    ? ''
    : available > 0
      ? t(', còn {count}', { count: formatCount(available) })
      : t(', hết hàng')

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
      title={t('Trả hoặc đổi hàng')}
      submitLabel={
        requested ? t('Lưu yêu cầu') : exchanging ? t('Tạo phiếu đổi') : t('Tạo phiếu trả')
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
              ? t('Đã ghi nhận yêu cầu.')
              : exchanging
                ? t('Đã tạo phiếu đổi hàng.')
                : t('Đã tạo phiếu trả hàng.'),
          ),
        )
      }
      onClose={onClose}
    >
      {overdue && (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          {t('Kiện này đã hết hạn đổi trả ngày {date}. Bạn vẫn tạo được phiếu.', {
            date: formatDate(lastMoment(overdue)),
          })}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {t(
          'Hàng đổi được giữ ngay cho khách. Tiền và tồn kho của hàng trả chỉ thay đổi khi bạn nhận lại hàng.',
        )}
      </p>
      <Quantities quantities={quantities}>
        {(row) => {
          const line = lineOf(row.key)
          const choices = (variants.data?.items ?? []).filter(
            ({ productId }) => productId === line?.productId,
          )
          return (
            <div className="grid gap-3 sm:grid-cols-2">
              <ChoiceField
                label={t('Lý do')}
                options={returnReasons}
                labels={returnReasonLabels}
                value={reasonOf(row.key)}
                onValueChange={(next) =>
                  next && setReasons((prev) => ({ ...prev, [row.key]: next }))
                }
              />
              <TextField
                label={t('Ghi chú')}
                maxLength={500}
                value={notes[row.key] ?? ''}
                onChange={(event) =>
                  setNotes((prev) => ({ ...prev, [row.key]: event.target.value }))
                }
              />
              {canExchange && (
                <SelectField
                  label={t('Đổi sang')}
                  hint={variants.error ? errorMessage(variants.error) : undefined}
                  options={[
                    { value: '', label: t('Không đổi, hoàn tiền') },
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
                  label={t('Giảm thêm cho hàng đổi')}
                  placeholder="0"
                  kind="money"
                  hint={t('Ví dụ khi shop chịu phần chênh lệch.')}
                  value={swapDiscounts[row.key] ?? ''}
                  onValueChange={(next) =>
                    setSwapDiscounts((prev) => ({ ...prev, [row.key]: next }))
                  }
                />
              )}
              <NumberField
                label={t('Phí nhập lại kho')}
                placeholder="0"
                kind="money"
                hint={t('Tổng phí cho các sản phẩm này, trừ vào tiền hàng trả.')}
                value={fees[row.key] ?? ''}
                onValueChange={(next) => setFees((prev) => ({ ...prev, [row.key]: next }))}
              />
            </div>
          )
        }}
      </Quantities>
      {canExchange && quantities.picked.length > 0 && (
        <ExchangeList
          label={t('Đổi lấy sản phẩm khác')}
          channelId={order.channelId}
          exchange={others}
        />
      )}
      <NumberField
        label={t('Phí gửi trả khách chịu')}
        hint={t('Trừ vào tiền hàng trả.')}
        kind="money"
        value={fee}
        onValueChange={setFee}
      />
      <CheckboxField
        label={t('Mới chỉ là yêu cầu')}
        hint={t(
          'Nhân viên sẽ duyệt hoặc từ chối trước khi khách gửi hàng về. Hàng đổi chưa được giữ.',
        )}
        checked={requested}
        onCheckedChange={setRequested}
      />
      {terms && (
        <SettlementRows
          title={t('Khi nhận đủ hàng')}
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
  if (title === 'Default Title') return t('Cái khác cùng loại')
  return title === line?.variantTitle ? t('{title} (cùng loại)', { title }) : title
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
                  aria-label={t('Bỏ {name}', { name })}
                  onClick={() => exchange.remove(variantId)}
                >
                  <CloseIcon />
                </Button>
              </div>
              <div role="group" aria-label={name} className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  label={t('Số lượng')}
                  error={Number(quantity) > 0 ? undefined : t('Nhập số lượng.')}
                  value={quantity}
                  onValueChange={(next) => exchange.change(variantId, { quantity: next })}
                />
                <NumberField
                  label={t('Giảm thêm')}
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
      <SearchPicker
        label={label}
        placeholder={t('Tên hoặc SKU')}
        query={(q) => variantSearch(q, channelId)}
        items={({ items }) => items}
        exclude={exchange.items.map(({ variantId }) => String(variantId))}
        option={(found) => ({
          key: String(found.id),
          label: variantName(found.productTitle, found.title),
          picture: (
            <>
              <Thumbnail imageId={found.imageId} />
              {found.color && <Swatch color={found.color} />}
            </>
          ),
          detail: `${formatMoney(found.price)}${stockText(found)}`,
        })}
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
      title={t('Hàng đổi của {name}', { name: record.name })}
      submitLabel={t('Lưu')}
      wide
      pending={save.isPending}
      error={save.error}
      disabled={value === null}
      onSubmit={() =>
        value && save.mutate({ items: value }, closeWith(onClose, t('Đã lưu hàng đổi.')))
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {t(
          'Cùng sản phẩm với hàng trả thì giữ giá khách đã mua, chỉ tính phần chênh giữa hai loại. Sản phẩm khác tính theo giá hôm nay. Bỏ hết nếu khách chỉ muốn nhận lại tiền.',
        )}
      </p>
      <ExchangeList label={t('Thêm sản phẩm')} channelId={order.channelId} exchange={exchange} />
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
    lines.some(({ lineId }) => lineId === waiting[0]?.lineId),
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
      title={t('Nhận hàng {name}', { name: record.name })}
      submitLabel={
        refund === 0
          ? t('Nhận hàng')
          : online
            ? t('Nhận hàng và hoàn tiền')
            : t('Nhận hàng và ghi nhận hoàn tiền')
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
              ? t('Đã nhận hàng. Hàng đổi đang chờ giao.')
              : t('Đã nhận hàng.'),
          ),
        )
      }
      onClose={onClose}
    >
      <Quantities quantities={quantities}>
        {(row) => (
          <CheckboxField
            label={t('Nhập lại kho')}
            checked={!damaged[row.key]}
            onCheckedChange={(good) => setDamaged((prev) => ({ ...prev, [row.key]: !good }))}
          />
        )}
      </Quantities>
      <RecordField
        label={t('Nhận tại')}
        options={known}
        value={locationId}
        onValueChange={(id) => id !== null && setChosen(id)}
      />
      {held && partly && (
        <CheckboxField
          label={t('Gửi hàng đổi luôn')}
          hint={t('Không chọn thì hàng đổi chờ đến khi khách gửi đủ hàng.')}
          checked={sendFirst}
          onCheckedChange={setSendFirst}
        />
      )}
      {arrival && (
        <SettlementRows
          title={t('Sau khi nhận hàng')}
          settlement={settlement}
          error={error}
          settled={settled}
        />
      )}
      {canRefund && arrival && owed > 0 && (
        <CheckboxField
          label={
            online
              ? t('Hoàn {amount} qua {gateway}', {
                  amount: formatMoney(owed),
                  gateway: online.gateway,
                })
              : t('Đã trả {amount} cho khách', { amount: formatMoney(owed) })
          }
          hint={
            online
              ? t(
                  '{gateway} chuyển trả khách ngay khi bạn bấm. Nếu trả bằng cách khác, đừng chọn ô này mà bấm Hoàn tiền ở trang đơn hàng sau khi nhận hàng.',
                  { gateway: online.gateway },
                )
              : t(
                  'Ghi nhận luôn tiền bạn đã trả lại bên ngoài hệ thống. Hệ thống không chuyển tiền.',
                )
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
        <p className="text-muted-foreground">{t('Đang tính tiền')}</p>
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
      <Row label={t('Hàng trả')} value={formatMoney(returned)} />
      {fees > 0 && <Row label={t('Phí')} value={formatMoney(-fees)} />}
      {exchanged > 0 && <Row label={t('Hàng đổi')} value={formatMoney(-exchanged)} />}
      {expected > 0 && <Row label={t('Hàng còn phải gửi về')} value={formatMoney(expected)} />}
      {before !== 0 && (
        <Row
          label={before > 0 ? t('Shop nợ khách từ trước') : t('Khách còn nợ từ trước')}
          value={formatMoney(before)}
        />
      )}
      <div className="border-t border-divider" />
      <Row
        strong
        label={
          balance > 0
            ? t('Cần hoàn cho khách')
            : balance < 0
              ? t('Khách trả thêm')
              : t('Không ai phải trả thêm')
        }
        value={balance === 0 ? '' : formatMoney(Math.abs(balance))}
      />
    </dl>
  )
}
