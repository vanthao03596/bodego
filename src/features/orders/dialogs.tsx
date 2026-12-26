import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../components/form-dialog'
import { CheckboxField, ChoiceField, RecordField, TextField } from '../../components/form-fields'
import { PickedList, SearchPicker } from '../../components/search-picker'
import { toast } from '../../components/toaster'
import { Quantities, ScanField, useQuantities } from '../../components/quantities'
import { formatCount } from '../../lib/format'
import { formatMoney, moneyText, parseMoney } from '../../lib/money'
import { useOnceKey } from '../../lib/use-once-key'
import { allLocationsQuery } from '../inventory/api'
import { variantSearch } from '../products/api'
import { variantName } from '../products/model'
import type { VariantRow } from '../products/model'
import { orderActions, updateTracking } from './api'
import { lastCarrier, rememberCarrier } from './carrier'
import {
  cancelReasonLabels,
  cancelReasons,
  expectedGateway,
  gatewayLabels,
  gateways,
  returnReasonLabels,
  returnReasons,
} from './model'
import { propertyLabel } from './draft'
import type { CancelReason, Gateway, Order, ReturnReason } from './model'

/*
 * One dialog per thing that can be done to an order. They only collect the
 * input: what's allowed is decided by the API, whose message shows in the dialog.
 */

interface DialogProps {
  order: Order
  onClose: () => void
}

export function lineName(order: Order, lineId: number) {
  const line = order.lines.find(({ id }) => id === lineId)
  if (!line) return 'Sản phẩm'
  // Two of the same product can differ in what the customer asked for.
  const wishes = Object.entries(line.properties ?? {}).map(
    ([key, value]) => `${propertyLabel(key)}: ${String(value)}`,
  )
  return [variantName(line.title, line.variantTitle), ...wishes].join(', ')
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
  const expected = expectedGateway(order)
  const [gateway, setGateway] = useState<Gateway>(
    gateways.find((known) => known === expected) ?? 'cash',
  )
  const pay = useMutation(orderActions.pay(order.id))
  return (
    <FormDialog
      title="Ghi nhận thanh toán"
      submitLabel="Ghi nhận thanh toán"
      needsPerson
      pending={pay.isPending}
      error={pay.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        pay.mutate(
          { key, amount, gateway },
          closeWith(onClose, `Đã ghi nhận thanh toán ${formatMoney(amount)}.`),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Dành cho tiền bạn đã nhận bên ngoài hệ thống. Khách không bị trừ tiền.
      </p>
      <TextField label="Số tiền" hint={`Còn phải thu ${formatMoney(-order.balance)}.`} {...field} />
      <ChoiceField
        label="Hình thức"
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
  const [carrier, setCarrier] = useState(lastCarrier)
  const [trackingNumber, setTrackingNumber] = useState('')
  const ship = useMutation(orderActions.ship(order.id))
  const delivered = shipment.deliveryMethod === 'shipping'
  return (
    <FormDialog
      title={
        delivered
          ? `Giao từ ${shipment.location}`
          : shipment.deliveryMethod === 'pickup'
            ? `Giao cho khách tại ${shipment.location}`
            : 'Giao cho khách'
      }
      submitLabel={
        // Less than everything has to stand out: it's what a mistake looks like too.
        quantities.counting && quantities.count < quantities.total
          ? `Giao ${formatCount(quantities.count)}/${formatCount(quantities.total)} món`
          : delivered
            ? 'Xác nhận đã giao'
            : 'Xác nhận hoàn tất'
      }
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
            carrier: delivered ? carrier.trim() : '',
            trackingNumber: trackingNumber.trim(),
          },
          {
            onSuccess: () => {
              if (delivered) rememberCarrier(carrier.trim())
              onClose()
              toast.success(delivered ? 'Đã xác nhận giao hàng.' : 'Đã xác nhận hoàn tất.')
            },
          },
        )
      }
      onClose={onClose}
    >
      <ScanField quantities={quantities} />
      <Quantities quantities={quantities} />
      {delivered && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Đơn vị vận chuyển"
            maxLength={100}
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
          />
          <TextField
            label="Mã vận đơn"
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

export function AddDialog({ order, onClose }: DialogProps) {
  const key = useOnceKey()
  const [variant, setVariant] = useState<VariantRow | null>(null)
  const [text, setText] = useState('1')
  const quantity = Number(text)
  const valid = Number.isInteger(quantity) && quantity > 0 && quantity <= 100_000
  const add = useMutation(orderActions.addItem(order.id))
  return (
    <FormDialog
      title="Thêm sản phẩm"
      submitLabel="Thêm sản phẩm"
      wide
      pending={add.isPending}
      error={add.error}
      disabled={!variant || !valid}
      onSubmit={() =>
        variant &&
        add.mutate(
          { key, variantId: variant.id, quantity },
          closeWith(onClose, 'Đã thêm sản phẩm.'),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Tính theo giá hôm nay của khách này, không áp dụng khuyến mãi. Tổng tiền sẽ tăng, phần chưa
        trả hiện trong mục Thanh toán.
      </p>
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
        <SearchPicker
          label="Sản phẩm"
          placeholder="Tên hoặc SKU"
          query={(q) => variantSearch(q, order.channelId)}
          items={({ items }) => items}
          option={(found) => ({
            key: String(found.id),
            label: variantName(found.productTitle, found.title),
            detail: `${formatMoney(found.price)}${found.tracked ? `, còn ${formatCount(found.available)}` : ''}`,
          })}
          onPick={setVariant}
        />
      )}
      <TextField
        label="Số lượng"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        error={valid ? undefined : 'Nhập số lượng.'}
      />
    </FormDialog>
  )
}

export function TrackingDialog({
  order,
  parcel,
  onClose,
}: DialogProps & { parcel: Order['fulfillments'][number] }) {
  const [carrier, setCarrier] = useState(parcel.carrier ?? '')
  const [trackingNumber, setTrackingNumber] = useState(parcel.trackingNumber ?? '')
  const save = useMutation(updateTracking(order.id, parcel.id))
  return (
    <FormDialog
      title={`Vận đơn của ${parcel.name}`}
      submitLabel="Lưu"
      pending={save.isPending}
      error={save.error}
      onSubmit={() =>
        save.mutate(
          { carrier: carrier.trim(), trackingNumber: trackingNumber.trim() },
          closeWith(onClose, 'Đã lưu vận đơn.'),
        )
      }
      onClose={onClose}
    >
      <TextField
        label="Đơn vị vận chuyển"
        maxLength={100}
        value={carrier}
        onChange={(event) => setCarrier(event.target.value)}
      />
      <TextField
        label="Mã vận đơn"
        autoComplete="off"
        maxLength={100}
        value={trackingNumber}
        onChange={(event) => setTrackingNumber(event.target.value)}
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
      title={`Từ chối ${record.name}?`}
      submitLabel="Từ chối"
      danger
      pending={decline.isPending}
      error={decline.error}
      onSubmit={() =>
        decline.mutate({ reason: reason.trim() }, closeWith(onClose, `Đã từ chối ${record.name}.`))
      }
      onClose={onClose}
    >
      <TextField
        label="Lý do"
        maxLength={500}
        hint="Chỉ để lưu nội bộ, không gửi cho khách."
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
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
      title="Bớt sản phẩm"
      submitLabel="Bớt sản phẩm"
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
          closeWith(onClose, 'Đã bớt sản phẩm.'),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Chỉ bớt được sản phẩm chưa giao. Tổng tiền giảm theo; nếu khách đã trả tiền, bạn sẽ phải
        hoàn phần chênh lệch.
      </p>
      <Quantities quantities={quantities} />
      <ChoiceField
        label="Lý do"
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
      label="Trả sản phẩm về kho"
      hint="Bỏ chọn nếu hàng bị hỏng hoặc mất."
      checked={checked}
      onCheckedChange={onChange}
    />
  )
}

export function CancelDialog({ order, onClose }: DialogProps) {
  const [restock, setRestock] = useState(true)
  const [reason, setReason] = useState<CancelReason>('customer')
  const cancel = useMutation(orderActions.cancel(order.id))
  return (
    <FormDialog
      title={`Hủy đơn ${order.number}?`}
      submitLabel="Hủy đơn"
      danger
      pending={cancel.isPending}
      error={cancel.error}
      onSubmit={() =>
        cancel.mutate({ reason, restock }, closeWith(onClose, `Đã hủy đơn ${order.number}.`))
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {order.paid > order.refunded
          ? 'Khách đã trả tiền. Hãy trả lại tiền riêng rồi bấm Hoàn tiền để ghi nhận. Không thể hoàn tác thao tác này.'
          : 'Không thể hoàn tác thao tác này.'}
      </p>
      <ChoiceField
        label="Lý do"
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
      title="Ghi nhận hoàn tiền"
      submitLabel="Ghi nhận hoàn tiền"
      needsPerson
      pending={refund.isPending}
      error={refund.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        refund.mutate(
          { key, amount, keepOwing: less && !settle, reason: reason.trim() },
          closeWith(onClose, `Đã ghi nhận hoàn ${formatMoney(amount)}.`),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Dành cho tiền bạn đã trả lại bên ngoài hệ thống. Hệ thống không chuyển tiền.
      </p>
      <TextField
        label="Số tiền"
        hint={
          owed > 0
            ? `Bạn cần hoàn cho khách ${formatMoney(owed)}.`
            : 'Bạn không nợ khách khoản nào. Khoản này là hỗ trợ thêm cho khách.'
        }
        {...field}
      />
      {less && (
        <CheckboxField
          label={`Không hoàn ${formatMoney(owed - amount)} còn lại nữa`}
          checked={settle}
          onCheckedChange={setSettle}
        />
      )}
      <TextField
        label="Lý do"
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
  const [fees, setFees] = useState<Record<number, string>>({})
  const reasonOf = (row: number) => reasons[row] ?? 'too_small'
  const restockingFee = (row: number) => parseMoney(fees[row]?.trim() || '0')
  const fee = useAmount(0)
  const [requested, setRequested] = useState(false)
  const start = useMutation(orderActions.startReturn(order.id))
  return (
    <FormDialog
      title="Tạo phiếu trả hàng"
      submitLabel={requested ? 'Lưu yêu cầu' : 'Tạo phiếu trả'}
      wide
      pending={start.isPending}
      error={start.error}
      disabled={
        quantities.picked.length === 0 ||
        quantities.picked.some(({ row }) => Number.isNaN(restockingFee(row.key))) ||
        Number.isNaN(fee.amount)
      }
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
              restockingFee: restockingFee(row.key),
            })),
            shippingFee: fee.amount,
            requested,
          },
          closeWith(onClose, requested ? 'Đã ghi nhận yêu cầu.' : 'Đã tạo phiếu trả hàng.'),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Tồn kho và tiền chỉ thay đổi khi bạn nhận lại hàng.
      </p>
      <Quantities quantities={quantities}>
        {(row) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <ChoiceField
              label="Lý do"
              options={returnReasons}
              labels={returnReasonLabels}
              value={reasonOf(row.key)}
              onValueChange={(next) => next && setReasons((prev) => ({ ...prev, [row.key]: next }))}
            />
            <TextField
              label="Ghi chú"
              maxLength={500}
              value={notes[row.key] ?? ''}
              onChange={(event) => setNotes((prev) => ({ ...prev, [row.key]: event.target.value }))}
            />
            <TextField
              label="Phí nhập lại kho"
              placeholder="0"
              inputMode="numeric"
              autoComplete="off"
              hint="Tổng phí cho các sản phẩm này, trừ vào số tiền hoàn."
              error={Number.isNaN(restockingFee(row.key)) ? 'Nhập số tiền.' : undefined}
              value={fees[row.key] ?? ''}
              onChange={(event) => setFees((prev) => ({ ...prev, [row.key]: event.target.value }))}
            />
          </div>
        )}
      </Quantities>
      <TextField label="Phí gửi trả khách chịu" hint="Trừ vào số tiền hoàn." {...fee.field} />
      <CheckboxField
        label="Mới chỉ là yêu cầu"
        hint="Nhân viên sẽ duyệt hoặc từ chối trước khi khách gửi hàng về."
        checked={requested}
        onCheckedChange={setRequested}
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
      title={`Nhận hàng ${record.name}`}
      submitLabel="Nhận hàng"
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
          closeWith(onClose, 'Đã nhận hàng.'),
        )
      }
      onClose={onClose}
    >
      <Quantities quantities={quantities}>
        {(row) => (
          <CheckboxField
            label="Nhập lại kho"
            checked={!damaged[row.key]}
            onCheckedChange={(good) => setDamaged((prev) => ({ ...prev, [row.key]: !good }))}
          />
        )}
      </Quantities>
      <RecordField
        label="Nhận tại"
        options={locations?.items ?? []}
        value={locationId}
        onValueChange={(id) => id !== null && setChosen(id)}
      />
    </FormDialog>
  )
}
