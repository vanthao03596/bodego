import { useState } from 'react'

import { FormDialog } from '../../../../components/form-dialog'
import { CheckboxField, TextField } from '../../../../components/form-fields'
import { NumberField } from '../../../../components/number-input'
import { useCan } from '../../../../lib/auth/auth'
import { counted } from '../../../../lib/format'
import { variantFormSchema } from '../../../../features/products/model'
import type { VariantForm } from '../../../../features/products/model'
import { m } from '../../../../lib/text'

const texts = [
  ['price', m.price()],
  ['compareAtPrice', m.compare_at_price()],
  ['unitCost', m.cost()],
  ['weightG', m.weight_g()],
  ['sku', 'SKU'],
] as const
const flags = [
  ['tracked', m.track_stock()],
  ['oversell', m.sell_when_out_of_stock()],
  ['requiresShipping', m.needs_shipping()],
  ['taxable', m.taxable()],
] as const
type TextKey = (typeof texts)[number][0]
type Flag = (typeof flags)[number][0]
export type VariantChanges = Partial<Pick<VariantForm, TextKey | Flag | 'imageIds'>>

/** Everything about one variant, or what several have in common. The form still has to be saved. */
export function VariantDetailsDialog({
  variants,
  onApply,
  onClose,
}: {
  variants: ReadonlyArray<VariantForm>
  onApply: (changes: VariantChanges) => void
  onClose: () => void
}) {
  const [changes, setChanges] = useState<VariantChanges>({})
  const canSeeCosts = useCan('costs.view')
  const several = variants.length > 1
  /** Undefined when they differ. */
  const shared = <K extends TextKey | Flag>(field: K): VariantForm[K] | undefined =>
    variants.every((variant) => variant[field] === variants[0][field])
      ? variants[0][field]
      : undefined

  const edit = (field: TextKey, text: string) => {
    const { [field]: _, ...rest } = changes
    // Emptied again, a field where they differ leaves them all as they were.
    const untouched = text === (shared(field) ?? '')
    setChanges(untouched ? rest : { ...rest, [field]: text })
  }
  const errorOf = (field: TextKey) => {
    const text = changes[field]
    return text === undefined
      ? undefined
      : variantFormSchema.shape[field].safeParse(text).error?.issues[0].message
  }

  return (
    <FormDialog
      title={
        several
          ? m.products_edit_variants({ count: counted(variants.length) })
          : m.products_variant_name({ name: variants[0].optionValues.join(' / ') })
      }
      submitLabel={m.apply()}
      wide
      pending={false}
      error={null}
      keepOnEscape={Object.keys(changes).length > 0}
      disabled={
        Object.keys(changes).length === 0 || texts.some(([field]) => errorOf(field) !== undefined)
      }
      onSubmit={() => {
        onApply(changes)
        onClose()
      }}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {texts
          // Every variant has its own SKU.
          .filter(
            ([field]) => (!several || field !== 'sku') && (canSeeCosts || field !== 'unitCost'),
          )
          .map(([field, label]) => {
            const props = {
              label,
              placeholder: shared(field) === undefined ? m.products_several_values() : undefined,
              error: errorOf(field),
              value: changes[field] ?? shared(field) ?? '',
              onValueChange: (text: string) => edit(field, text),
            }
            return field === 'sku' ? (
              <TextField key={field} autoComplete="off" {...props} />
            ) : (
              <NumberField key={field} kind={field === 'weightG' ? 'whole' : 'money'} {...props} />
            )
          })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {flags.map(([field, label]) => (
          <CheckboxField
            key={field}
            label={label}
            checked={changes[field] ?? shared(field) ?? 'indeterminate'}
            onCheckedChange={(checked) => setChanges({ ...changes, [field]: checked })}
          />
        ))}
      </div>
    </FormDialog>
  )
}
