import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { toast } from '../../../../components/toaster'
import { Badge, Card, CardHeader } from '../../../../components/ui'
import { orderActions } from '../../../../features/orders/api'
import { lineName } from '../../../../features/orders/draft'
import { returnReasonName, returnStatusBadge } from '../../../../features/orders/model'
import type { Order } from '../../../../features/orders/model'
import { variantName } from '../../../../features/products/model'
import { useCan } from '../../../../lib/auth/auth'
import { formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { errorMessage } from '../../../../lib/utils'
import { Row, Rows } from './rows'

interface ReturnCardProps {
  order: Order
  record: Order['returns'][number]
  onReceive: () => void
  onExchange: () => void
  onDecline: () => void
}

export function ReturnCard({ order, record, onReceive, onExchange, onDecline }: ReturnCardProps) {
  const canReturn = useCan('orders.return')
  const [closing, setClosing] = useState(false)
  const closeReturn = useMutation(orderActions.closeReturn(order.id, record.id))
  const approve = useMutation(orderActions.approveReturn(order.id, record.id))
  const isOpen = record.status === 'open'
  const [statusLabel, statusTone] = returnStatusBadge(record.status)
  const exchanged = record.exchange.length > 0
  // The part of what they got that only the rest of the old products would settle.
  const unpaid = Math.min(order.expected, record.value)
  const close = () =>
    closeReturn.mutate(undefined, {
      onSuccess: () => {
        setClosing(false)
        toast.success(`Đã đóng ${record.name}.`)
      },
      onError: (error) => {
        if (!closing) toast.error(errorMessage(error)) // The dialog shows its own.
      },
    })
  return (
    <Card>
      <CardHeader
        title={`Phiếu ${exchanged ? 'đổi' : 'trả'} ${record.name}`}
        actions={
          canReturn && isOpen ? (
            <span className="flex gap-2">
              <Button
                disabled={closeReturn.isPending}
                onClick={() => (exchanged ? setClosing(true) : close())}
              >
                Không nhận thêm nữa
              </Button>
              <Button onClick={onReceive}>Nhận hàng</Button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              {canReturn && record.status === 'requested' && (
                <>
                  <Button disabled={approve.isPending} onClick={onDecline}>
                    Từ chối
                  </Button>
                  <Button
                    variant="primary"
                    disabled={approve.isPending}
                    onClick={() =>
                      approve.mutate(
                        {},
                        {
                          onSuccess: () => toast.success(`Đã duyệt ${record.name}.`),
                          onError: (error) => toast.error(errorMessage(error)),
                        },
                      )
                    }
                  >
                    Duyệt
                  </Button>
                </>
              )}
            </span>
          )
        }
      />
      <Rows>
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
                    Phí nhập lại kho {formatMoney(line.restockingFee)}
                  </span>
                )}
              </>
            }
            value={`Đã nhận ${formatCount(line.received)}/${formatCount(line.quantity)}`}
          />
        ))}
        {record.shippingFee > 0 && (
          <Row label="Phí gửi trả khách chịu" value={formatMoney(record.shippingFee)} />
        )}
        {record.declineReason && <p>Từ chối: {record.declineReason}</p>}
      </Rows>
      <Exchange order={order} record={record} onChange={canReturn ? onExchange : undefined} />
      {closing && (
        <ConfirmDialog
          title={`Không nhận thêm hàng của ${record.name}?`}
          description={
            record.exchangeSentAt === null
              ? 'Khách sẽ không nhận được hàng đổi, và hàng đang giữ cho khách được bán lại. Nếu vẫn muốn đổi cho khách, hãy bấm Gửi hàng đổi trước.'
              : unpaid > 0
                ? `Khách đã được đổi hàng, nên sẽ phải trả ${formatMoney(unpaid)} cho phần hàng cũ không gửi về.`
                : 'Khách giữ phần hàng chưa gửi về. Số tiền của đơn không thay đổi.'
          }
          confirmLabel="Không nhận thêm nữa"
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
          <h3 className="text-sm font-medium">Hàng đổi</h3>
          <p className="text-sm text-muted-foreground">{exchangeState(record)}</p>
        </div>
        {change && (
          <span className="flex gap-2">
            {exchange.length > 0 && record.status === 'open' && (
              <Button
                disabled={send.isPending}
                onClick={() =>
                  send.mutate(undefined, {
                    onSuccess: () => toast.success('Hàng đổi đã chuyển sang chờ giao.'),
                    onError: (error) => toast.error(errorMessage(error)),
                  })
                }
              >
                Gửi hàng đổi trước
              </Button>
            )}
            <Button disabled={send.isPending} onClick={change}>
              {exchange.length > 0 ? 'Sửa hàng đổi' : 'Thêm hàng đổi'}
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
                  {`${variantName(line.title, line.variantTitle)} ×\u00a0${formatCount(line.quantity)}`}
                  <span className="block text-muted-foreground">
                    {[
                      line.sku && `SKU ${line.sku}`,
                      line.keepsPrice ? 'Theo giá khách đã mua' : 'Theo giá hôm nay',
                      line.extraDiscount > 0 && `giảm thêm ${formatMoney(line.extraDiscount)}`,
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
                  ? 'Khách trả thêm khi đổi xong'
                  : difference > 0
                    ? 'Hoàn cho khách khi đổi xong'
                    : 'Đổi ngang giá'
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
  if (exchange.length === 0) return 'Khách nhận lại tiền.'
  if (exchangeSentAt !== null) return 'Đã vào đơn, xem trong mục Sản phẩm.'
  if (status === 'requested') return 'Chưa giữ hàng. Hàng được giữ khi bạn duyệt.'
  if (status !== 'open') return 'Không gửi.'
  const places = [...new Set(exchange.map(({ location }) => location).filter(Boolean))]
  return `Đang giữ tại ${places.join(', ')}, gửi khi hàng cũ về đủ.`
}
