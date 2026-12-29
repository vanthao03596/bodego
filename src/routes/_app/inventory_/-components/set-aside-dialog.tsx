import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { ChoiceField, RecordField } from '../../../../components/form-fields'
import { NumberField } from '../../../../components/number-input'
import { formatCount } from '../../../../lib/format'
import { useOnceKey } from '../../../../lib/use-once-key'
import { inventoryResource } from '../../../../features/inventory/api'
import { setAsideReasonLabels, setAsideReasons } from '../../../../features/inventory/model'
import type { InventoryItem, SetAsideReason } from '../../../../features/inventory/model'
import { t } from '../../../../lib/text'

const directions = ['aside', 'back'] as const
type Direction = (typeof directions)[number]
const directionLabels: Record<Direction, string> = {
  aside: t('Giữ lại, không bán'),
  back: t('Đưa ra bán lại'),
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
      title={t('Giữ hàng lại')}
      submitLabel={direction === 'aside' ? t('Giữ lại') : t('Đưa ra bán')}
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
            direction === 'aside' ? t('Đã giữ hàng lại.') : t('Đã đưa ra bán lại.'),
          ),
        )
      }
      onClose={onClose}
    >
      <RecordField
        label={t('Địa điểm // one')}
        options={item.levels.map((other) => ({ id: other.locationId, name: other.location }))}
        value={locationId}
        onValueChange={(id) => id !== null && setLocationId(id)}
      />
      <ChoiceField
        label={t('Việc cần làm // a choice')}
        options={directions}
        labels={directionLabels}
        value={direction}
        onValueChange={(next) => next && setDirection(next)}
      />
      <NumberField
        label={t('Số lượng')}
        value={text}
        onValueChange={setText}
        error={
          text !== '' && !valid
            ? t('Nhập từ {min} đến {max}.', { min: 1, max: formatCount(max) })
            : undefined
        }
        hint={
          direction === 'aside'
            ? t('Ở đây có {count} đang bán.', { count: formatCount(max) })
            : t('Ở đây có {count} đang giữ lại.', { count: formatCount(max) })
        }
      />
      <ChoiceField
        label={t('Lý do')}
        options={setAsideReasons}
        labels={setAsideReasonLabels}
        value={reason}
        onValueChange={(next) => next && setReason(next)}
      />
    </FormDialog>
  )
}
