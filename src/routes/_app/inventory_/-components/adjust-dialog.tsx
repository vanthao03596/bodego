import { useMutation } from '@tanstack/react-query'
import { Controller } from 'react-hook-form'
import { z } from 'zod'

import { ChoiceField, FormSelectField } from '../../../../components/form-fields'
import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { FormNumberField } from '../../../../components/number-input'
import { formatCount } from '../../../../lib/format'
import { useOnceKey } from '../../../../lib/use-once-key'
import { useZodForm } from '../../../../lib/use-zod-form'
import { inventoryResource } from '../../../../features/inventory/api'
import { adjustmentReasonLabels, adjustmentReasons } from '../../../../features/inventory/model'
import type { AdjustmentReason, InventoryItem } from '../../../../features/inventory/model'
import { t } from '../../../../lib/text'

const formSchema = z.object({
  locationId: z.coerce.number<string>().int().positive(t('Chọn một địa điểm.')),
  delta: z.string().transform((text, context) => {
    const delta = Number(text.trim().replace('−', '-'))
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
      context.addIssue({ code: 'custom', message: t('Nhập số lượng cần thêm, hoặc -3 để bớt 3.') })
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
  const {
    control,
    submit,
    watch,
    formState: { errors },
  } = useZodForm({
    schema: formSchema,
    values: { locationId: String(item.levels[0]?.locationId ?? ''), delta: '', reason: 'received' },
    serverError: adjust.error,
    onSubmit: (values) =>
      adjust.mutate({ key, ...values }, closeWith(onClose, t('Đã cập nhật tồn kho.'))),
  })
  const [locationId, delta] = watch(['locationId', 'delta'])
  const level = item.levels.find((other) => String(other.locationId) === locationId)
  const after = level ? level.available + (Number(delta) || 0) : 0

  return (
    <FormDialog
      title={t('Điều chỉnh tồn kho')}
      submitLabel={t('Điều chỉnh // a button')}
      pending={adjust.isPending}
      error={adjust.error}
      onSubmit={submit}
      onClose={onClose}
    >
      <FormSelectField
        label={t('Địa điểm // one')}
        control={control}
        name="locationId"
        options={item.levels.map((other) => ({
          value: String(other.locationId),
          label: other.location,
        }))}
        error={errors.locationId?.message}
      />
      <FormNumberField
        label={t('Thêm hoặc bớt')}
        control={control}
        name="delta"
        negative
        placeholder={t('10 hoặc -3')}
        hint={
          level &&
          t('Có thể bán: hiện có {available}, sau điều chỉnh còn {after}.', {
            available: formatCount(level.available),
            after: formatCount(after),
          })
        }
        error={errors.delta?.message}
      />
      <Controller
        control={control}
        name="reason"
        render={({ field: { onChange, ...field } }) => (
          <ChoiceField
            label={t('Lý do')}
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
