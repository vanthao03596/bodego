import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { ChoiceField, RecordField, TextField } from '../../../../components/form-fields'
import { formatCount } from '../../../../lib/format'
import { useOnceKey } from '../../../../lib/use-once-key'
import { inventoryResource } from '../../../../features/inventory/api'
import { setAsideReasonLabels, setAsideReasons } from '../../../../features/inventory/model'
import type { InventoryItem, SetAsideReason } from '../../../../features/inventory/model'

const directions = ['aside', 'back'] as const
type Direction = (typeof directions)[number]
const directionLabels: Record<Direction, string> = {
  aside: 'Giữ lại, không bán',
  back: 'Đưa ra bán lại',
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
      title="Giữ hàng lại"
      submitLabel={direction === 'aside' ? 'Giữ lại' : 'Đưa ra bán'}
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
          closeWith(onClose, direction === 'aside' ? 'Đã giữ hàng lại.' : 'Đã đưa ra bán lại.'),
        )
      }
      onClose={onClose}
    >
      <RecordField
        label="Địa điểm"
        options={item.levels.map((other) => ({ id: other.locationId, name: other.location }))}
        value={locationId}
        onValueChange={(id) => id !== null && setLocationId(id)}
      />
      <ChoiceField
        label="Việc cần làm"
        options={directions}
        labels={directionLabels}
        value={direction}
        onValueChange={(next) => next && setDirection(next)}
      />
      <TextField
        label="Số lượng"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        error={text !== '' && !valid ? `Nhập từ 1 đến ${formatCount(max)}.` : undefined}
        hint={`Ở đây có ${formatCount(max)} ${direction === 'aside' ? 'đang bán' : 'đang giữ lại'}.`}
      />
      <ChoiceField
        label="Lý do"
        options={setAsideReasons}
        labels={setAsideReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
    </FormDialog>
  )
}
