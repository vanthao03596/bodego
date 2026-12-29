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
import { m } from '../../../../lib/text'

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
          {m.orders_mark_as_delivered()}
        </Button>
      )}
      <Menu>
        <MenuTrigger variant="ghost" size="sm" aria-label={m.actions_for({ name: parcel.name })}>
          {m.actions()}
        </MenuTrigger>
        <MenuContent>
          {parcel.deliveryStatus === 'refused' && (
            <MenuItem value="delivered" onSelect={() => say('delivered')}>
              {m.orders_mark_as_delivered()}
            </MenuItem>
          )}
          {parcel.deliveryStatus !== 'refused' && (
            <MenuItem value="refused" onSelect={() => setRefusing(true)}>
              {m.orders_mark_as_refused()}
            </MenuItem>
          )}
          {parcel.deliveryStatus !== 'in_transit' && (
            <MenuItem value="in_transit" onSelect={() => say('in_transit')}>
              {m.orders_back_to_on_its_way()}
            </MenuItem>
          )}
          <MenuItem value="tracking" onSelect={onEdit}>
            {m.orders_edit_tracking()}
          </MenuItem>
        </MenuContent>
      </Menu>
      {refusing && (
        <ConfirmDialog
          title={m.orders_did_customer_refuse({ name: parcel.name })}
          description={
            <>
              <p>{m.orders_this_opens_return_for_whole()}</p>
              {order.balance < 0 && <p>{m.orders_once_everything_in_order()}</p>}
            </>
          }
          confirmLabel={m.orders_mark_as_refused()}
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
