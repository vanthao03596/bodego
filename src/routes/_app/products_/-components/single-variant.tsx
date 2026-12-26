import type { FieldErrors, UseFormRegister } from 'react-hook-form'

import { FormCheckboxField, TextField } from '../../../../components/form-fields'
import { FormNumberField } from '../../../../components/number-input'
import type { Product, ProductForm } from '../../../../features/products/model'
import { useCan } from '../../../../lib/auth/auth'
import { Available } from './variant-table'
import type { FormControl } from './variant-table'

/** Price and stock of a product without options. */
export function SingleVariant({
  control,
  register,
  errors,
  saved,
}: {
  control: FormControl
  register: UseFormRegister<ProductForm>
  errors: FieldErrors<ProductForm>['variants']
  saved?: Product['variants'][number]
}) {
  const canStock = useCan('inventory.adjust')
  const canSeeCosts = useCan('costs.view')
  const wrong = errors?.[0]
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FormNumberField
          label="Giá"
          error={wrong?.price?.message}
          control={control}
          name="variants.0.price"
          kind="money"
        />
        <FormNumberField
          label="Giá so sánh"
          error={wrong?.compareAtPrice?.message}
          control={control}
          name="variants.0.compareAtPrice"
          kind="money"
        />
        {canSeeCosts && (
          <FormNumberField
            label="Giá vốn"
            error={wrong?.unitCost?.message}
            control={control}
            name="variants.0.unitCost"
            kind="money"
          />
        )}
        <TextField
          label="SKU"
          autoComplete="off"
          error={wrong?.sku?.message}
          {...register('variants.0.sku')}
        />
        <FormNumberField
          label="Cân nặng (g)"
          error={wrong?.weightG?.message}
          control={control}
          name="variants.0.weightG"
        />
        {saved ? (
          <div className="grid content-start gap-2 text-sm">
            <span className="font-medium">Có thể bán</span>
            <span className="tabular-nums">
              <Available variant={saved} />
            </span>
          </div>
        ) : (
          canStock && (
            <FormNumberField
              label="Tồn kho"
              error={wrong?.initialStock?.message}
              control={control}
              name="variants.0.initialStock"
            />
          )
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormCheckboxField control={control} name="variants.0.tracked" label="Theo dõi tồn kho" />
        <FormCheckboxField control={control} name="variants.0.oversell" label="Bán khi hết hàng" />
        <FormCheckboxField
          control={control}
          name="variants.0.requiresShipping"
          label="Cần giao hàng"
        />
        <FormCheckboxField control={control} name="variants.0.taxable" label="Tính thuế" />
      </div>
    </>
  )
}
