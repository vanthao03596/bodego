import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { ChoiceField, RecordField } from '../../../../components/form-fields'
import { NumberField } from '../../../../components/number-input'
import { counted } from '../../../../lib/format'
import { useOnceKey } from '../../../../lib/use-once-key'
import { inventoryResource } from '../../../../features/inventory/api'
import { setAsideReasonLabels, setAsideReasons } from '../../../../features/inventory/model'
import type { InventoryItem, SetAsideReason } from '../../../../features/inventory/model'
import { m } from '../../../../lib/text'

const directions = ['aside', 'back'] as const
type Direction = (typeof directions)[number]
const directionLabels: Record<Direction, string> = {
  aside: m.inventory_set_aside_not_for_sale(),
  back: m.inventory_put_back_for_sale(),
}

/** Moves stock between "for sale" and "set aside". What's on hand stays the same. */
export function SetAsideDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const key = useOnceKey()
  const [locationId, setLocationId] = useState(item.levels[0]?.locationId)
  const [direction, setDirection] = useState<Direction>('aside')
  const [text, setText] = useState('')
  const [reason, setReason] = useState<SetAsideReason>('quality_check')
  const setAside = useMutation(
    inventoryResource.action<{
      key: string
      locationId: number
      delta: number
      reason: SetAsideReason
    }>(item.id, 'set-aside'),
  )
  const level = item.levels.find((other) => other.locationId === locationId)
  const max = Math.max(0, (direction === 'aside' ? level?.available : level?.unavailable) ?? 0)
  const quantity = Number(text)
  const valid = Number.isInteger(quantity) && quantity > 0 && quantity <= max

  return (
    <FormDialog
      title={m.inventory_set_aside()}
      submitLabel={direction === 'aside' ? m.set_aside() : m.inventory_put_up_for_sale()}
      pending={setAside.isPending}
      error={setAside.error}
      disabled={!valid}
      onSubmit={() =>
        level &&
        setAside.mutate(
          {
            key,
            locationId: level.locationId,
            delta: direction === 'aside' ? quantity : -quantity,
            reason,
          },
          closeWith(
            onClose,
            direction === 'aside'
              ? m.inventory_set_items_aside()
              : m.inventory_put_items_back_for_sale(),
          ),
        )
      }
      onClose={onClose}
    >
      <RecordField
        label={m.location()}
        options={item.levels.map((other) => ({ id: other.locationId, name: other.location }))}
        value={locationId}
        onValueChange={(id) => id !== null && setLocationId(id)}
      />
      <ChoiceField
        label={m.inventory_what_to_do()}
        options={directions}
        labels={directionLabels}
        value={direction}
        onValueChange={(next) => next && setDirection(next)}
      />
      <NumberField
        label={m.quantity()}
        value={text}
        onValueChange={setText}
        error={text !== '' && !valid ? m.enter_from_to({ min: 1, max: counted(max) }) : undefined}
        hint={
          direction === 'aside'
            ? m.inventory_for_sale_here({ count: counted(max) })
            : m.inventory_set_aside_here({ count: counted(max) })
        }
      />
      <ChoiceField
        label={m.reason()}
        options={setAsideReasons}
        labels={setAsideReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
    </FormDialog>
  )
}
