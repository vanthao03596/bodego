import { useMutation } from '@tanstack/react-query'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { buttonLook } from '../../../../components/styles'
import { toast } from '../../../../components/toaster'
import { orderActions } from '../../../../features/orders/api'
import { deliveryLabels } from '../../../../features/orders/model'
import type { DeliveryStatus, Order } from '../../../../features/orders/model'
import { errorMessage } from '../../../../lib/utils'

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
    <span className="flex items-center gap-1">
      {parcel.deliveryStatus === 'in_transit' && (
        <Button size="sm" disabled={deliver.isPending} onClick={() => say('delivered')}>
          Khách đã nhận
        </Button>
      )}
      <Menu>
        <MenuTrigger
          {...buttonLook({ variant: 'ghost', size: 'sm' })}
          aria-label={`Thao tác với ${parcel.name}`}
        >
          Thao tác
        </MenuTrigger>
        <MenuContent>
          {parcel.deliveryStatus === 'refused' && (
            <MenuItem value="delivered" onSelect={() => say('delivered')}>
              Khách đã nhận
            </MenuItem>
          )}
          {parcel.deliveryStatus !== 'refused' && (
            <MenuItem value="refused" onSelect={() => setRefusing(true)}>
              Khách không nhận
            </MenuItem>
          )}
          {parcel.deliveryStatus !== 'in_transit' && (
            <MenuItem value="in_transit" onSelect={() => say('in_transit')}>
              Chuyển lại thành đang giao
            </MenuItem>
          )}
          <MenuItem value="tracking" onSelect={onEdit}>
            Sửa vận đơn
          </MenuItem>
        </MenuContent>
      </Menu>
      {refusing && (
        <ConfirmDialog
          title={`Khách không nhận ${parcel.name}?`}
          description={
            <>
              <p>
                Một phiếu trả hàng được mở cho cả kiện. Khi hàng về, bấm Nhận hàng trả để nhập lại
                kho.
              </p>
              {order.balance < 0 && (
                <p>
                  Khi mọi sản phẩm của đơn đã về đủ, khách không còn nợ gì, kể cả phí vận chuyển.
                </p>
              )}
            </>
          }
          confirmLabel="Khách không nhận"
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
