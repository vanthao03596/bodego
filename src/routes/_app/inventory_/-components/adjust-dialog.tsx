import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'

import { FormChoiceField, FormSelectField } from '../../../../components/form-fields'
import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { FormNumberField } from '../../../../components/number-input'
import { counted } from '../../../../lib/format'
import { useOnceKey } from '../../../../lib/use-once-key'
import { useZodForm } from '../../../../lib/use-zod-form'
import { inventoryResource } from '../../../../features/inventory/api'
import { adjustmentReasonLabels, adjustmentReasons } from '../../../../features/inventory/model'
import type { AdjustmentReason, InventoryItem } from '../../../../features/inventory/model'
import { m } from '../../../../lib/text'

const formSchema = z.object({
  locationId: z.coerce.number<string>().int().positive(m.choose_location()),
  delta: z.string().transform((text, context) => {
    const delta = Number(text.trim().replace('−', '-'))
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
      context.addIssue({ code: 'custom', message: m.inventory_enter_how_many_to_add() })
    }
    return delta
  }),
  reason: z.enum(adjustmentReasons),
})

interface Adjustment {
  key: string
  locationId: number
  delta: number
  reason: AdjustmentReason
}

export function AdjustDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const key = useOnceKey()
  const adjust = useMutation(inventoryResource.action<Adjustment>(item.id, 'adjustments'))
  const { control, submit, watch } = useZodForm({
    schema: formSchema,
    values: { locationId: String(item.levels[0]?.locationId ?? ''), delta: '', reason: 'received' },
    serverError: adjust.error,
    onSubmit: (values) =>
      adjust.mutate({ key, ...values }, closeWith(onClose, m.inventory_updated_stock())),
  })
  const [locationId, delta] = watch(['locationId', 'delta'])
  const level = item.levels.find((other) => String(other.locationId) === locationId)
  const after = level ? level.available + (Number(delta) || 0) : 0

  return (
    <FormDialog
      title={m.inventory_adjust_stock()}
      submitLabel={m.inventory_adjust()}
      pending={adjust.isPending}
      error={adjust.error}
      onSubmit={submit}
      onClose={onClose}
    >
      <FormSelectField
        label={m.location()}
        control={control}
        name="locationId"
        options={item.levels.map((other) => ({
          value: String(other.locationId),
          label: other.location,
        }))}
      />
      <FormNumberField
        label={m.inventory_add_or_take_away()}
        control={control}
        name="delta"
        negative
        placeholder={m.inventory_10_or_3()}
        hint={
          level &&
          m.inventory_available_now_afterwards({
            available: counted(level.available),
            after: counted(after),
          })
        }
      />
      <FormChoiceField
        label={m.reason()}
        options={adjustmentReasons}
        labels={adjustmentReasonLabels}
        control={control}
        name="reason"
      />
    </FormDialog>
  )
}
