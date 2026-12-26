import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../components/form-dialog'
import { ChoiceField, SelectField, TextField } from '../../components/form-fields'
import { formatCount } from '../../lib/format'
import { useOnceKey } from '../../lib/use-once-key'
import { inventoryResource } from './api'
import { setAsideReasonLabels, setAsideReasons } from './model'
import type { InventoryItem, SetAsideReason } from './model'

const directions = ['aside', 'back'] as const
type Direction = (typeof directions)[number]
const directionLabels: Record<Direction, string> = {
  aside: 'Set aside, not for sale',
  back: 'Put back on sale',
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
      title="Set stock aside"
      submitLabel={direction === 'aside' ? 'Set aside' : 'Put back'}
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
          closeWith(onClose, direction === 'aside' ? 'Set aside.' : 'Back on sale.'),
        )
      }
      onClose={onClose}
    >
      <SelectField
        label="Location"
        value={locationId}
        onChange={(event) => setLocationId(Number(event.target.value))}
      >
        {item.levels.map((other) => (
          <option key={other.locationId} value={other.locationId}>
            {other.location}
          </option>
        ))}
      </SelectField>
      <ChoiceField
        label="What to do"
        options={directions}
        labels={directionLabels}
        value={direction}
        onValueChange={(next) => next && setDirection(next)}
      />
      <TextField
        label="How many"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        error={text !== '' && !valid ? `Enter 1 to ${formatCount(max)}.` : undefined}
        hint={`${formatCount(max)} ${direction === 'aside' ? 'for sale' : 'set aside'} here.`}
      />
      <ChoiceField
        label="Reason"
        options={setAsideReasons}
        labels={setAsideReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
    </FormDialog>
  )
}
