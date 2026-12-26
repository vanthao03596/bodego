import { SheetDialog } from '../../../../components/sheet/dialog'
import type { SheetColumn } from '../../../../components/sheet'
import { useCan } from '../../../../lib/auth/auth'
import { tidyCount } from '../../../../lib/format'
import { tidyMoney } from '../../../../lib/money'
import { variantFormSchema } from '../../../../features/products/model'
import type { VariantForm } from '../../../../features/products/model'

const fields = [
  ['price', 'Giá', tidyMoney],
  ['compareAtPrice', 'Giá so sánh', tidyMoney],
  ['unitCost', 'Giá vốn', tidyMoney],
  ['sku', 'SKU', undefined],
  // The form reads grams without separators.
  ['weightG', 'Cân nặng (g)', (text: string) => tidyCount(text).replaceAll('.', '')],
] as const
export type VariantTexts = Partial<Pick<VariantForm, (typeof fields)[number][0]>>

const nameOf = ({ optionValues }: VariantForm) => optionValues.join(' / ')
const columns: Array<SheetColumn<VariantForm>> = [
  { id: 'name', header: 'Biến thể', text: nameOf },
  ...fields.map(([id, header, format]): SheetColumn<VariantForm> => ({
    id,
    header,
    align: id === 'sku' ? undefined : 'right',
    className: 'min-w-28',
    text: (variant) => variant[id],
    format,
    // A price that's still missing is the form's to point out.
    error: (text) =>
      text === ''
        ? undefined
        : variantFormSchema.shape[id].safeParse(text).error?.issues[0].message,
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
      title="Nhập nhanh biến thể"
      columns={canSeeCosts ? columns : columns.filter(({ id }) => id !== 'unitCost')}
      rows={variants}
      rowLabel={nameOf}
      onApply={onApply}
      onClose={onClose}
    />
  )
}
