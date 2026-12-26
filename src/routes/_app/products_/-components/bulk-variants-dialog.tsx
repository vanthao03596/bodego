import { useState } from 'react'

import { FormDialog } from '../../../../components/form-dialog'
import { SelectField, TextField } from '../../../../components/form-fields'
import { toast } from '../../../../components/toaster'
import { formatCount } from '../../../../lib/format'
import { variantFormSchema } from '../../../../features/products/model'
import type { ProductForm, VariantForm } from '../../../../features/products/model'

const fields = [
  ['price', 'Giá'],
  ['compareAtPrice', 'Giá so sánh'],
  ['unitCost', 'Giá vốn'],
  ['weightG', 'Cân nặng (g)'],
] as const
type Changes = Partial<Pick<VariantForm, (typeof fields)[number][0]>>

/** Fills in the same price, cost or weight for several variants. The form still has to be saved. */
export function BulkVariantsDialog({
  options,
  variants,
  onApply,
  onClose,
}: {
  options: ProductForm['options']
  variants: ReadonlyArray<VariantForm>
  onApply: (indexes: Array<number>, changes: Changes) => void
  onClose: () => void
}) {
  const scopes = [
    { value: 'all', label: 'Tất cả biến thể', matches: () => true },
    ...options.flatMap(({ name, values }, index) =>
      values.map((value) => ({
        value: JSON.stringify([index, value]),
        label: `${name}: ${value}`,
        matches: ({ optionValues }: VariantForm) => optionValues[index] === value,
      })),
    ),
  ]
  const [scope, setScope] = useState('all')
  const [texts, setTexts] = useState<Changes>({})
  const matches = scopes.find(({ value }) => value === scope)?.matches ?? (() => false)
  const indexes = variants.flatMap((variant, index) => (matches(variant) ? [index] : []))
  const changes = Object.fromEntries(
    Object.entries(texts).filter(([, text]) => text.trim() !== ''),
  ) as Changes
  const errorOf = (field: keyof Changes) =>
    changes[field] === undefined
      ? undefined
      : variantFormSchema.shape[field].safeParse(changes[field]).error?.issues[0].message

  return (
    <FormDialog
      title="Sửa nhiều biến thể"
      submitLabel={`Áp dụng cho ${formatCount(indexes.length)} biến thể`}
      pending={false}
      error={null}
      disabled={
        indexes.length === 0 ||
        Object.keys(changes).length === 0 ||
        fields.some(([field]) => errorOf(field) !== undefined)
      }
      onSubmit={() => {
        onApply(indexes, changes)
        onClose()
        toast.success(`Đã điền cho ${formatCount(indexes.length)} biến thể. Nhớ lưu sản phẩm.`)
      }}
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">Ô để trống giữ nguyên giá trị cũ.</p>
      <SelectField
        label="Áp dụng cho"
        options={scopes.map(({ value, label }) => ({ value, label }))}
        value={scope}
        onValueChange={setScope}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(([field, label]) => (
          <TextField
            key={field}
            label={label}
            inputMode="numeric"
            autoComplete="off"
            error={errorOf(field)}
            value={texts[field] ?? ''}
            onChange={(event) => setTexts({ ...texts, [field]: event.target.value })}
          />
        ))}
      </div>
    </FormDialog>
  )
}
