import { SheetDialog, errorOf } from '../../../../components/sheet/dialog'
import type { SheetColumn } from '../../../../components/sheet'
import { useCan } from '../../../../lib/auth/auth'
import { plainCount } from '../../../../lib/format'
import { tidyMoney } from '../../../../lib/money'
import { variantFormSchema } from '../../../../features/products/model'
import type { VariantForm } from '../../../../features/products/model'
import { m } from '../../../../lib/text'

const fields = [
  ['price', m.price(), tidyMoney],
  ['compareAtPrice', m.compare_at_price(), tidyMoney],
  ['unitCost', m.cost(), tidyMoney],
  ['sku', 'SKU', undefined],
  // The form reads grams without separators.
  ['weightG', m.weight_g(), plainCount],
] as const
export type VariantTexts = Partial<Pick<VariantForm, (typeof fields)[number][0]>>

const nameOf = ({ optionValues }: VariantForm) => optionValues.join(' / ')
const columns: Array<SheetColumn<VariantForm>> = [
  { id: 'name', header: m.variant(), text: nameOf },
  ...fields.map(([id, header, format]): SheetColumn<VariantForm> => ({
    id,
    header,
    align: id === 'sku' ? undefined : 'right',
    className: 'min-w-28',
    text: (variant) => variant[id],
    format,
    error: errorOf(variantFormSchema.shape[id]),
  })),
]

/** The prices, costs, SKUs and weights of all variants in one sheet. */
export function VariantSheetDialog({
  variants,
  onApply,
  onClose,
}: {
  variants: ReadonlyArray<VariantForm>
  onApply: (index: number, changes: VariantTexts) => void
  onClose: () => void
}) {
  const canSeeCosts = useCan('costs.view')
  return (
    <SheetDialog
      title={m.products_quick_entry_of_variants()}
      columns={canSeeCosts ? columns : columns.filter(({ id }) => id !== 'unitCost')}
      rows={variants}
      rowLabel={nameOf}
      onApply={onApply}
      onClose={onClose}
    />
  )
}
