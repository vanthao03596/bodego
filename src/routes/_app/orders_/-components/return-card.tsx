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
import { formatCount, formatDateTime } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { errorMessage } from '../../../../lib/utils'
import { t } from '../../../../lib/text'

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
        toast.success(t('Đã đóng {name}.', { name: record.name }))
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
            ? t('Phiếu đổi {name}', { name: record.name })
            : t('Phiếu trả {name}', { name: record.name })
        }
        actions={
          canReturn && isOpen ? (
            <span className="flex gap-2">
              <Button
                disabled={closeReturn.isPending}
                onClick={() => (exchanged ? setClosing(true) : close())}
              >
                {t('Không nhận thêm nữa')}
              </Button>
              <Button onClick={onReceive}>{t('Nhận hàng')}</Button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              {canReturn && record.status === 'requested' && (
                <>
                  <Button onClick={onDecline}>{t('Từ chối')}</Button>
                  <Button variant="primary" onClick={onApprove}>
                    {t('Duyệt')}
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
            {t('Khách gửi từ trang bán hàng lúc {time}', {
              time: formatDateTime(record.createdAt),
            })}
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
                    {t('Phí nhập lại kho {amount}', {
                      amount: formatMoney(line.restockingFee),
                    })}
                  </span>
                )}
              </>
            }
            value={t('Đã nhận {count}/{total}', {
              count: formatCount(line.received),
              total: formatCount(line.quantity),
            })}
          />
        ))}
        {record.shippingFee > 0 && (
          <Row label={t('Phí gửi trả khách chịu')} value={formatMoney(record.shippingFee)} />
        )}
        {record.declineReason && <p>{t('Từ chối: {reason}', { reason: record.declineReason })}</p>}
      </Rows>
      <Exchange order={order} record={record} onChange={canReturn ? onExchange : undefined} />
      {closing && (
        <ConfirmDialog
          title={t('Không nhận thêm hàng của {name}?', { name: record.name })}
          description={
            record.exchangeSentAt === null
              ? t(
                  'Khách sẽ không nhận được hàng đổi, và hàng đang giữ cho khách được bán lại. Nếu vẫn muốn đổi cho khách, hãy bấm Gửi hàng đổi trước.',
                )
              : unpaid > 0
                ? t(
                    'Khách đã được đổi hàng, nên sẽ phải trả {amount} cho phần hàng cũ không gửi về.',
                    { amount: formatMoney(unpaid) },
                  )
                : t('Khách giữ phần hàng chưa gửi về. Số tiền của đơn không thay đổi.')
          }
          confirmLabel={t('Không nhận thêm nữa')}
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
          <h3 className="text-sm font-medium">{t('Hàng đổi')}</h3>
          <p className="text-sm text-muted-foreground">{exchangeState(record)}</p>
        </div>
        {change && (
          <span className="flex gap-2">
            {exchange.length > 0 && record.status === 'open' && (
              <Button
                disabled={send.isPending}
                onClick={() =>
                  send.mutate(undefined, {
                    onSuccess: () => toast.success(t('Hàng đổi đã chuyển sang chờ giao.')),
                    onError: (error) => toast.error(errorMessage(error)),
                  })
                }
              >
                {t('Gửi hàng đổi trước')}
              </Button>
            )}
            <Button disabled={send.isPending} onClick={change}>
              {exchange.length > 0 ? t('Sửa hàng đổi') : t('Thêm hàng đổi')}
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
                  {t('{name} × {quantity}', {
                    name: variantName(line.title, line.variantTitle),
                    quantity: formatCount(line.quantity),
                  })}
                  <span className="block text-muted-foreground">
                    {[
                      line.sku && `SKU ${line.sku}`,
                      line.keepsPrice ? t('Theo giá khách đã mua') : t('Theo giá hôm nay'),
                      line.extraDiscount > 0 &&
                        t('giảm thêm {amount}', {
                          amount: formatMoney(line.extraDiscount),
                        }),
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
                  ? t('Khách trả thêm khi đổi xong')
                  : difference > 0
                    ? t('Hoàn cho khách khi đổi xong')
                    : t('Đổi ngang giá')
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
  if (exchange.length === 0) return t('Khách nhận lại tiền.')
  if (exchangeSentAt !== null) return t('Đã vào đơn, xem trong mục Sản phẩm.')
  if (status === 'requested') return t('Chưa giữ hàng. Hàng được giữ khi bạn duyệt.')
  if (status !== 'open') return t('Không gửi.')
  const places = [...new Set(exchange.map(({ location }) => location).filter(Boolean))]
  return t('Đang giữ tại {places}, gửi khi hàng cũ về đủ.', { places: places.join(', ') })
}
