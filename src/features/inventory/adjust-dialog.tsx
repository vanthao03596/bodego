import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Controller } from 'react-hook-form'
import { z } from 'zod'

import { ChoiceField, SelectField, TextField } from '../../components/form-fields'
import { FormDialog } from '../../components/form-dialog'
import { toast } from '../../components/toaster'
import { formatCount } from '../../lib/format'
import { useZodForm } from '../../lib/use-zod-form'
import { inventoryResource } from './api'
import { adjustmentReasonLabels, adjustmentReasons } from './model'
import type { AdjustmentReason, InventoryItem } from './model'

const formSchema = z.object({
  locationId: z.coerce.number<string>().int().positive('Choose a location.'),
  delta: z.string().transform((text, context) => {
    const delta = Number(text.trim().replace('−', '-'))
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
      context.addIssue({ code: 'custom', message: 'Enter how many to add, or -3 to remove 3.' })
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
  // One key for as long as the dialog is open: submitting again after a lost
  // answer doesn't change the stock twice.
  const [key] = useState(() => crypto.randomUUID())
  const adjust = useMutation(inventoryResource.action<Adjustment>(item.id, 'adjustments'))
  const {
    register,
    control,
    submit,
    watch,
    formState: { errors },
  } = useZodForm({
    schema: formSchema,
    values: { locationId: String(item.levels[0]?.locationId ?? ''), delta: '', reason: 'received' },
    serverError: adjust.error,
    onSubmit: (values) =>
      adjust.mutate(
        { key, ...values },
        {
          onSuccess: () => {
            onClose()
            toast.success('Stock updated.')
          },
        },
      ),
  })
  const [locationId, delta] = watch(['locationId', 'delta'])
  const level = item.levels.find((other) => String(other.locationId) === locationId)
  const after = level ? level.available + (Number(delta) || 0) : 0

  return (
    <FormDialog
      title="Adjust stock"
      submitLabel="Adjust"
      pending={adjust.isPending}
      error={adjust.error}
      onSubmit={submit}
      onClose={onClose}
    >
      <SelectField label="Location" error={errors.locationId?.message} {...register('locationId')}>
        {item.levels.map((other) => (
          <option key={other.locationId} value={other.locationId}>
            {other.location}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Add or remove"
        placeholder="10 or -3"
        autoComplete="off"
        hint={
          level &&
          `Available: ${formatCount(level.available)} now, ${formatCount(after)} afterwards.`
        }
        error={errors.delta?.message}
        {...register('delta')}
      />
      <Controller
        control={control}
        name="reason"
        render={({ field: { onChange, ...field } }) => (
          <ChoiceField
            label="Reason"
            options={adjustmentReasons}
            labels={adjustmentReasonLabels}
            onValueChange={onChange}
            {...field}
          />
        )}
      />
    </FormDialog>
  )
}
