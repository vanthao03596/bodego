import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { useController, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormDateField } from '../../../../components/date-field'
import { FormSelectField, recordOptions, TextField } from '../../../../components/form-fields'
import { CloseIcon } from '../../../../components/icons'
import { FormNumberInput } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { RecordPicker } from '../../../../components/record-picker'
import { SearchPicker } from '../../../../components/search-picker'
import { allLocationsQuery, inventoryResource } from '../../../../features/inventory/api'
import { variantName } from '../../../../features/products/model'
import { activeSuppliersQuery, suppliersWith } from '../../../../features/suppliers/api'
import { createSupplier } from '../../../../features/suppliers/supplier-dialog'
import { supplierLabel, transferFormSchema } from '../../../../features/transfers/model'
import type {
  Transfer,
  TransferForm as Values,
  TransferInput,
} from '../../../../features/transfers/model'
import { useCan } from '../../../../lib/auth/auth'
import { formatCount } from '../../../../lib/format'
import { useZodForm } from '../../../../lib/use-zod-form'

interface TransferFormProps {
  values: Values
  /** The draft being edited. */
  record?: Transfer
  saving: boolean
  error: Error | null
  submitLabel: string
  onSubmit: (values: TransferInput, reset: (saved: Values) => void) => void
}

/** A transfer that didn't leave yet. */
export function TransferForm({
  values,
  record,
  saving,
  error,
  submitLabel,
  onSubmit,
}: TransferFormProps) {
  const canEdit = useCan('inventory.transfer')
  const seesSuppliers = useCan('purchases.view')
  const canAddSupplier = useCan('purchases.edit')
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const { data: suppliers } = useQuery({ ...activeSuppliersQuery, enabled: seesSuppliers })
  /** Which button was pressed. */
  const asDraft = useRef(false)
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: transferFormSchema,
    values,
    record,
    serverError: error,
    onSubmit: (transfer, _changes, reset) =>
      onSubmit({ ...transfer, draft: asDraft.current }, reset),
  })
  const items = useFieldArray({ control, name: 'items', keyName: 'key' })
  const from = Number(useWatch({ control, name: 'fromLocationId' })) || undefined
  const { onChange: pickSupplier, ...supplier } = useController({
    control,
    name: 'supplierId',
  }).field

  return (
    <form
      onSubmit={(event) => {
        asDraft.current = false
        submit(event)
      }}
      noValidate
    >
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <FormSection title="Sản phẩm">
          <SearchPicker
            label="Thêm sản phẩm"
            placeholder="Tên hoặc SKU"
            query={(q) =>
              inventoryResource.queries.list({
                q,
                locationId: from,
                sort: 'product',
                pageSize: 25,
              })
            }
            items={(page) => page.items}
            option={(item) => ({
              key: String(item.id),
              label: variantName(item.productTitle, item.variantTitle),
              detail: `còn ${formatCount(item.available)}`,
            })}
            exclude={items.fields.map(({ inventoryItemId }) => String(inventoryItemId))}
            onPick={(item) =>
              items.append(
                {
                  inventoryItemId: item.id,
                  label: variantName(item.productTitle, item.variantTitle),
                  quantity: '1',
                },
                { shouldFocus: false },
              )
            }
            error={errors.items?.message ?? errors.items?.root?.message}
          />
          {items.fields.length > 0 && (
            <ul className="divide-y divide-divider text-sm">
              {items.fields.map((item, index) => (
                <li key={item.key} className="flex items-center gap-3 py-3">
                  <p className="min-w-0 flex-1 font-medium">{item.label}</p>
                  <FormNumberInput
                    aria-label={`Số lượng ${item.label}`}
                    invalid={errors.items?.[index]?.quantity !== undefined}
                    className="w-24"
                    align="right"
                    control={control}
                    name={`items.${index}.quantity`}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Bỏ ${item.label}`}
                    onClick={() => items.remove(index)}
                  >
                    <CloseIcon />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </FormSection>
        <FormSection title="Phiếu chuyển">
          <FormSelectField
            label="Từ"
            control={control}
            name="fromLocationId"
            options={[{ value: '', label: supplierLabel }, ...recordOptions(locations.items)]}
          />
          {from === undefined && seesSuppliers && (
            <RecordPicker
              label="Nhà cung cấp"
              emptyLabel="Không ghi"
              options={suppliersWith(
                suppliers?.items ?? [],
                record?.supplierId && record.supplier
                  ? { id: record.supplierId, name: record.supplier }
                  : undefined,
              )}
              create={canAddSupplier ? createSupplier : undefined}
              error={errors.supplierId?.message}
              {...supplier}
              onValueChange={pickSupplier}
            />
          )}
          <FormSelectField
            label="Đến"
            control={control}
            name="toLocationId"
            error={errors.toLocationId?.message}
            options={[{ value: '', label: 'Chọn' }, ...recordOptions(locations.items)]}
          />
          <FormDateField
            label="Ngày dự kiến"
            control={control}
            name="expectedOn"
            error={errors.expectedOn?.message}
          />
          <TextField
            label="Mã tham chiếu"
            autoComplete="off"
            hint="Số hóa đơn hoặc mã vận đơn."
            error={errors.reference?.message}
            {...register('reference')}
          />
        </FormSection>
      </fieldset>
      <FormFooter
        needs="inventory.transfer"
        dirty={isDirty}
        ready={record !== undefined}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        secondary={
          <Button
            disabled={!isDirty || saving}
            onClick={(event) => {
              asDraft.current = true
              submit(event)
            }}
          >
            Lưu nháp
          </Button>
        }
      />
    </form>
  )
}
