import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { closeWith } from '../../../../components/form-dialog'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../../../components/menu'
import { toast } from '../../../../components/toaster'
import { orderActions } from '../../../../features/orders/api'
import { deliveryLabels } from '../../../../features/orders/model'
import type { DeliveryStatus, Order } from '../../../../features/orders/model'
import { useCompanies, waybillActions } from '../../../../features/carriers/api'
import { sizeName } from '../../../../features/carriers/model'
import { errorMessage } from '../../../../lib/utils'
import { m } from '../../../../lib/text'
import { useEmailed } from './dialogs'

/** Says what became of a parcel after it was handed to the carrier. */
export function ParcelActions({
  order,
  parcel,
  onEdit,
  onCancel,
}: {
  order: Order
  parcel: Order['fulfillments'][number]
  onEdit: () => void
  onCancel: () => void
}) {
  const [refusing, setRefusing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const { waybill } = parcel
  const companyOf = useCompanies()
  const print = usePrintLabel(order.id)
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
          {waybill ? (
            <>
              <MenuSeparator />
              {companyOf(waybill.carrier).labelSizes.map((size) => (
                <MenuItem key={size} value={size} onSelect={() => print(waybill.code, size)}>
                  {m.carrier_print_label({ size: sizeName(size) })}
                </MenuItem>
              ))}
              {parcel.deliveryStatus === 'in_transit' && (
                <MenuItem value="cancel-waybill" destructive onSelect={() => setCancelling(true)}>
                  {m.carrier_cancel_waybill()}
                </MenuItem>
              )}
            </>
          ) : (
            <MenuItem value="tracking" onSelect={onEdit}>
              {m.orders_edit_tracking()}
            </MenuItem>
          )}
          {parcel.cancellable && (
            <MenuItem value="cancel" destructive onSelect={onCancel}>
              {m.orders_cancel_shipment()}
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {waybill && cancelling && (
        <CancelWaybill
          orderId={order.id}
          code={waybill.code}
          carrier={companyOf(waybill.carrier).name}
          onClose={() => setCancelling(false)}
        />
      )}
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

/** Opens the label in a new tab, to print it from there. */
function usePrintLabel(orderId: number) {
  const label = useMutation(waybillActions.label(orderId))
  return (code: string, size: string) => {
    // Browsers only let a press open a tab, not the answer that comes later.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    label.mutate(
      { code, size },
      {
        onSuccess: ({ url, pdf }) => {
          const page = pdf === null ? url : fileUrl(pdf)
          if (tab) tab.location.replace(page)
          else window.location.assign(page)
        },
        onError: (error) => {
          tab?.close()
          toast.error(errorMessage(error))
        },
      },
    )
  }
}

/** The address of a file for this browser only, until the page with the order closes. */
function fileUrl(pdf: string) {
  const bytes = Uint8Array.from(atob(pdf), (char) => char.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
}

function CancelWaybill({
  orderId,
  code,
  carrier,
  onClose,
}: {
  orderId: number
  code: string
  carrier: string
  onClose: () => void
}) {
  const cancel = useMutation(waybillActions.cancel(orderId, code))
  return (
    <ConfirmDialog
      title={m.carrier_cancel_waybill_question({ code })}
      description={m.carrier_what_cancelling_does({ carrier })}
      confirmLabel={m.carrier_cancel_waybill()}
      pending={cancel.isPending}
      error={cancel.error ? errorMessage(cancel.error) : undefined}
      onConfirm={() =>
        cancel.mutate(undefined, closeWith(onClose, m.carrier_cancelled_waybill({ code })))
      }
      onCancel={onClose}
    />
  )
}

/** Has what's in a parcel wait to ship again. */
export function CancelShipmentDialog({
  order,
  parcel,
  onClose,
}: {
  order: Order
  parcel: Order['fulfillments'][number]
  onClose: () => void
}) {
  const { name, trackingNumber, waybill } = parcel
  const companyOf = useCompanies()
  // What customers collect at the shop has no email of its own.
  const emailed = useEmailed(order) && parcel.deliveryStatus === 'in_transit'
  const cancel = useMutation(orderActions.cancelShipment(order.id, parcel.id))
  return (
    <ConfirmDialog
      title={m.orders_cancel_shipment_question({ name })}
      description={
        <div className="space-y-2">
          <p>{m.orders_what_cancelling_shipment_does()}</p>
          {waybill ? (
            <p>
              {m.carrier_waybill_goes_too({
                code: waybill.code,
                carrier: companyOf(waybill.carrier).name,
              })}
            </p>
          ) : (
            trackingNumber && <p>{m.orders_tell_the_carrier_too({ code: trackingNumber })}</p>
          )}
          {emailed && <p>{m.orders_cancelled_shipment_has_no_email()}</p>}
        </div>
      }
      confirmLabel={m.orders_cancel_shipment()}
      // "Cancel" could be either of the two.
      cancelLabel={m.close()}
      pending={cancel.isPending}
      error={cancel.error ? errorMessage(cancel.error) : undefined}
      onConfirm={() =>
        cancel.mutate(undefined, closeWith(onClose, m.orders_cancelled_shipment({ name })))
      }
      onCancel={onClose}
    />
  )
}
