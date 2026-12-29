import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../../components/menu'
import { toast } from '../../../../components/toaster'
import { orderActions } from '../../../../features/orders/api'
import { deliveryLabels } from '../../../../features/orders/model'
import type { DeliveryStatus, Order } from '../../../../features/orders/model'
import { errorMessage } from '../../../../lib/utils'
import { t } from '../../../../lib/text'

/** Says what became of a parcel after it was handed to the carrier. */
export function ParcelActions({
  order,
  parcel,
  onEdit,
}: {
  order: Order
  parcel: Order['fulfillments'][number]
  onEdit: () => void
}) {
  const [refusing, setRefusing] = useState(false)
  const deliver = useMutation(orderActions.deliver(order.id, parcel.id))
  const say = (status: DeliveryStatus) =>
    deliver.mutate(
      { status },
      {
        onSuccess: () => {
          setRefusing(false)
          toast.success(`${parcel.name}: ${deliveryLabels[status].toLowerCase()}.`)
        },
        onError: (error) => {
          // The dialog shows its own.
          if (status !== 'refused') toast.error(errorMessage(error))
        },
      },
    )

  return (
    <span className="flush-r flex items-center gap-1">
      {parcel.deliveryStatus === 'in_transit' && (
        <Button disabled={deliver.isPending} onClick={() => say('delivered')}>
          {t('Khách đã nhận // a button')}
        </Button>
      )}
      <Menu>
        <MenuTrigger
          variant="ghost"
          size="sm"
          aria-label={t('Thao tác với {name}', { name: parcel.name })}
        >
          {t('Thao tác')}
        </MenuTrigger>
        <MenuContent>
          {parcel.deliveryStatus === 'refused' && (
            <MenuItem value="delivered" onSelect={() => say('delivered')}>
              {t('Khách đã nhận // a button')}
            </MenuItem>
          )}
          {parcel.deliveryStatus !== 'refused' && (
            <MenuItem value="refused" onSelect={() => setRefusing(true)}>
              {t('Khách không nhận // a button')}
            </MenuItem>
          )}
          {parcel.deliveryStatus !== 'in_transit' && (
            <MenuItem value="in_transit" onSelect={() => say('in_transit')}>
              {t('Chuyển lại thành đang giao')}
            </MenuItem>
          )}
          <MenuItem value="tracking" onSelect={onEdit}>
            {t('Sửa vận đơn')}
          </MenuItem>
        </MenuContent>
      </Menu>
      {refusing && (
        <ConfirmDialog
          title={t('Khách không nhận {name}?', { name: parcel.name })}
          description={
            <>
              <p>
                {t(
                  'Một phiếu trả hàng được mở cho cả kiện. Khi hàng về, bấm Nhận hàng trả để nhập lại kho.',
                )}
              </p>
              {order.balance < 0 && (
                <p>
                  {t(
                    'Khi mọi sản phẩm của đơn đã về đủ, khách không còn nợ gì, kể cả phí vận chuyển.',
                  )}
                </p>
              )}
            </>
          }
          confirmLabel={t('Khách không nhận // a button')}
          pending={deliver.isPending}
          error={deliver.error ? errorMessage(deliver.error) : undefined}
          onConfirm={() => say('refused')}
          onCancel={() => {
            setRefusing(false)
            deliver.reset()
          }}
        />
      )}
    </span>
  )
}
