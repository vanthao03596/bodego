import type { FieldErrors, UseFormRegister } from 'react-hook-form'

import { FormCheckboxField, TextField } from '../../../../components/form-fields'
import type { Product, ProductForm } from '../../../../features/products/model'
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
  const wrong = errors?.[0]
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <TextField
          label="Giá"
          inputMode="numeric"
          autoComplete="off"
          error={wrong?.price?.message}
          {...register('variants.0.price')}
        />
        <TextField
          label="Giá so sánh"
          inputMode="numeric"
          autoComplete="off"
          error={wrong?.compareAtPrice?.message}
          {...register('variants.0.compareAtPrice')}
        />
        <TextField
          label="Giá vốn"
          inputMode="numeric"
          autoComplete="off"
          error={wrong?.unitCost?.message}
          {...register('variants.0.unitCost')}
        />
        <TextField
          label="SKU"
          autoComplete="off"
          error={wrong?.sku?.message}
          {...register('variants.0.sku')}
        />
        <TextField
          label="Cân nặng (g)"
          inputMode="numeric"
          autoComplete="off"
          error={wrong?.weightG?.message}
          {...register('variants.0.weightG')}
        />
        {saved ? (
          <div className="grid content-start gap-2 text-sm">
            <span className="font-medium">Có thể bán</span>
            <span className="tabular-nums">
              <Available variant={saved} />
            </span>
          </div>
        ) : (
          <TextField
            label="Tồn kho"
            inputMode="numeric"
            autoComplete="off"
            error={wrong?.initialStock?.message}
            {...register('variants.0.initialStock')}
          />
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
