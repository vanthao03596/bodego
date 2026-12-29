import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { CheckboxField, ChoiceField, TextField } from '../../../../components/form-fields'
import { NumberField } from '../../../../components/number-input'
import { PickedList, SearchPicker } from '../../../../components/search-picker'
import { toast } from '../../../../components/toaster'
import { Quantities, ScanField, useQuantities } from '../../../../components/quantities'
import { formatCount } from '../../../../lib/format'
import { formatMoney, moneyText, parseMoney } from '../../../../lib/money'
import { useOnceKey } from '../../../../lib/use-once-key'
import { Swatch } from '../../../../features/colors/swatch'
import { variantSearch } from '../../../../features/products/api'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { variantName } from '../../../../features/products/model'
import type { VariantRow } from '../../../../features/products/model'
import { gatewayQuery, orderActions, updateTracking } from '../../../../features/orders/api'
import { lastCarrier, rememberCarrier } from '../../../../features/orders/carrier'
import {
  cancelReasonLabels,
  cancelReasons,
  expectedGateway,
  gatewayLabels,
  gatewayName,
  gateways,
  paidThrough,
} from '../../../../features/orders/model'
import { lineName } from '../../../../features/orders/draft'
import type { CancelReason, Gateway, Order } from '../../../../features/orders/model'
import { t } from '../../../../lib/text'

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
      title={t('Ghi nhận thanh toán')}
      submitLabel={t('Ghi nhận thanh toán')}
      needsPerson
      pending={pay.isPending}
      error={pay.error}
      disabled={!(amount > 0)}
      onSubmit={() =>
        pay.mutate(
          { key, amount, gateway },
          closeWith(
            onClose,
            t('Đã ghi nhận thanh toán {amount}.', { amount: formatMoney(amount) }),
          ),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {t('Dành cho tiền bạn đã nhận bên ngoài hệ thống. Khách không bị trừ tiền.')}
      </p>
      <NumberField
        label={t('Số tiền')}
        hint={t('Còn phải thu {amount}.', { amount: formatMoney(-order.balance) })}
        {...field}
      />
      <ChoiceField
        label={t('Hình thức')}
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
          ? t('Giao từ {location}', { location: shipment.location })
          : shipment.deliveryMethod === 'pickup'
            ? t('Giao cho khách tại {location}', { location: shipment.location })
            : t('Giao cho khách')
      }
      submitLabel={
        // Less than everything has to stand out: it's what a mistake looks like too.
        quantities.counting && quantities.count < quantities.total
          ? t('Giao {count}/{total} món', {
              count: formatCount(quantities.count),
              total: formatCount(quantities.total),
            })
          : delivered
            ? t('Xác nhận đã gửi')
            : t('Xác nhận hoàn tất')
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
              toast.success(delivered ? t('Đã xác nhận gửi hàng.') : t('Đã xác nhận hoàn tất.'))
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
            label={t('Đơn vị vận chuyển')}
            maxLength={100}
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
          />
          <TextField
            label={t('Mã vận đơn')}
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
      title={t('Thêm sản phẩm')}
      submitLabel={t('Thêm sản phẩm')}
      wide
      pending={add.isPending}
      error={add.error}
      disabled={!variant || !valid}
      onSubmit={() =>
        variant &&
        add.mutate(
          { key, variantId: variant.id, quantity },
          closeWith(onClose, t('Đã thêm sản phẩm.')),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {t(
          'Tính theo giá hôm nay của khách này, không áp dụng khuyến mãi. Tổng tiền sẽ tăng, phần chưa trả hiện trong mục Thanh toán.',
        )}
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
          label={t('Sản phẩm // one')}
          placeholder={t('Tên hoặc SKU')}
          query={(q) => variantSearch(q, order.channelId)}
          items={({ items }) => items}
          option={(found) => ({
            key: String(found.id),
            label: variantName(found.productTitle, found.title),
            picture: (
              <>
                <Thumbnail imageId={found.imageId} />
                {found.color && <Swatch color={found.color} />}
              </>
            ),
            detail: `${formatMoney(found.price)}${found.tracked ? t(', còn {count}', { count: formatCount(found.available) }) : ''}`,
          })}
          onPick={setVariant}
        />
      )}
      <NumberField
        label={t('Số lượng')}
        value={text}
        onValueChange={setText}
        error={valid ? undefined : t('Nhập số lượng.')}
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
      title={t('Vận đơn của {name}', { name: parcel.name })}
      submitLabel={t('Lưu')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() =>
        save.mutate(
          { carrier: carrier.trim(), trackingNumber: trackingNumber.trim() },
          closeWith(onClose, t('Đã lưu vận đơn.')),
        )
      }
      onClose={onClose}
    >
      <TextField
        label={t('Đơn vị vận chuyển')}
        maxLength={100}
        value={carrier}
        onChange={(event) => setCarrier(event.target.value)}
      />
      <TextField
        label={t('Mã vận đơn')}
        autoComplete="off"
        maxLength={100}
        value={trackingNumber}
        onChange={(event) => setTrackingNumber(event.target.value)}
      />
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
      title={t('Duyệt {name}?', { name: record.name })}
      submitLabel={t('Duyệt')}
      pending={approve.isPending}
      error={approve.error}
      disabled={Number.isNaN(amount)}
      onSubmit={() =>
        approve.mutate(
          { shippingFee: amount },
          closeWith(onClose, t('Đã duyệt {name}.', { name: record.name })),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {record.exchange.length > 0
          ? t('Hàng đổi được giữ ngay cho khách. Khi hàng cũ về, bấm Nhận hàng để gửi hàng đổi.')
          : t('Khi hàng về, bấm Nhận hàng để hoàn tiền cho khách.')}
        {record.online && ` ${t('Khách xem được phiếu và phí gửi trả ở trang đơn hàng.')}`}
      </p>
      <NumberField
        label={t('Phí gửi trả khách chịu')}
        hint={t('Trừ vào tiền hàng trả.')}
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
      title={t('Từ chối {name}?', { name: record.name })}
      submitLabel={t('Từ chối')}
      danger
      pending={decline.isPending}
      error={decline.error}
      onSubmit={() =>
        decline.mutate(
          { reason: reason.trim() },
          closeWith(onClose, t('Đã từ chối {name}.', { name: record.name })),
        )
      }
      onClose={onClose}
    >
      <TextField
        label={t('Lý do')}
        maxLength={500}
        hint={
          record.online
            ? t('Khách đọc được lý do này ở trang đơn hàng.')
            : t('Chỉ để lưu nội bộ, không gửi cho khách.')
        }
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
      title={t('Bớt sản phẩm')}
      submitLabel={t('Bớt sản phẩm')}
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
          closeWith(onClose, t('Đã bớt sản phẩm.')),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {t(
          'Chỉ bớt được sản phẩm chưa giao. Tổng tiền giảm theo; nếu khách đã trả tiền, bạn sẽ phải hoàn phần chênh lệch.',
        )}
      </p>
      <Quantities quantities={quantities} />
      <ChoiceField
        label={t('Lý do')}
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
      label={t('Trả sản phẩm về kho')}
      hint={t('Bỏ chọn nếu hàng bị hỏng hoặc mất.')}
      checked={checked}
      onCheckedChange={onChange}
    />
  )
}

export function CancelDialog({ order, onClose }: DialogProps) {
  const online = useOnlineMoney(order)
  const [restock, setRestock] = useState(true)
  const [reason, setReason] = useState<CancelReason>('customer')
  const cancel = useMutation(orderActions.cancel(order.id))
  return (
    <FormDialog
      title={t('Hủy đơn {number}?', { number: order.number })}
      submitLabel={t('Hủy đơn')}
      danger
      pending={cancel.isPending}
      error={cancel.error}
      onSubmit={() =>
        cancel.mutate(
          { reason, restock },
          closeWith(onClose, t('Đã hủy đơn {number}.', { number: order.number })),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {online
          ? `${t('Khách đã trả tiền qua {gateway}. Hủy xong, hãy bấm Hoàn tiền để trả lại.', { gateway: online.gateway })} `
          : order.paid > order.refunded &&
            `${t('Khách đã trả tiền. Hãy trả lại tiền riêng rồi bấm Hoàn tiền để ghi nhận.')} `}
        {t('Không thể hoàn tác thao tác này.')}
      </p>
      <ChoiceField
        label={t('Lý do')}
        options={cancelReasons}
        labels={cancelReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
      <RestockField checked={restock} onChange={setRestock} />
    </FormDialog>
  )
}

/** Money that the shop's gateway can give back. Undefined if there is none. */
export function useOnlineMoney(order: Order) {
  const { data } = useQuery(gatewayQuery)
  const amount = data?.name ? paidThrough(order, data.name) : 0
  if (!data || amount <= 0) return undefined
  const gateway = data.name === 'fake' ? t('Cổng thử') : gatewayName(data.name)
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
  const through = online && !outside
  const less = amount > 0 && amount < owed
  return (
    <FormDialog
      title={online ? t('Hoàn tiền') : t('Ghi nhận hoàn tiền')}
      submitLabel={
        through
          ? t('Hoàn tiền qua {gateway}', { gateway: online.gateway })
          : t('Ghi nhận hoàn tiền')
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
              ? t('Đã hoàn {amount} cho khách.', { amount: formatMoney(amount) })
              : t('Đã ghi nhận hoàn {amount}.', { amount: formatMoney(amount) }),
          ),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {through
          ? t(
              '{gateway} chuyển trả khách ngay khi bạn bấm. Tiền về thẻ của khách sau khoảng 5 đến 10 ngày làm việc.',
              { gateway: online.gateway },
            )
          : t('Dành cho tiền bạn đã trả lại bên ngoài hệ thống. Hệ thống không chuyển tiền.')}
        {through &&
          online.mixed &&
          ` ${t('Khách trả {amount} qua {gateway}, phần còn lại bạn tự trả.', { amount: formatMoney(online.amount), gateway: online.gateway })}`}
      </p>
      <TextField
        label={t('Số tiền')}
        hint={
          owed > 0
            ? t('Bạn cần hoàn cho khách {amount}.', { amount: formatMoney(owed) })
            : t('Bạn không nợ khách khoản nào. Khoản này là hỗ trợ thêm cho khách.')
        }
        {...field}
      />
      {online && (
        <CheckboxField
          label={t('Tôi đã trả lại bằng cách khác')}
          hint={t('Ví dụ bằng tiền mặt. {gateway} sẽ không chuyển tiền nữa.', {
            gateway: online.gateway,
          })}
          checked={outside}
          onCheckedChange={setOutside}
        />
      )}
      {less && (
        <CheckboxField
          label={t('Không hoàn {amount} còn lại nữa', { amount: formatMoney(owed - amount) })}
          checked={settle}
          onCheckedChange={setSettle}
        />
      )}
      <TextField
        label={t('Lý do')}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  )
}
