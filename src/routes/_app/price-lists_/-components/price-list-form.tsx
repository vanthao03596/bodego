import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormSelectField, recordOptions, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormNumberField, FormNumberInput } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { FormRecordPicker } from '../../../../components/record-picker'
import { SearchPicker } from '../../../../components/search-picker'
import type { SheetColumn } from '../../../../components/sheet'
import { SheetDialog } from '../../../../components/sheet/dialog'
import { useCan } from '../../../../lib/auth/auth'
import { tidyCount } from '../../../../lib/format'
import { formatMoney, moneyText, requiredMoney, tidyMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import { useZodForm } from '../../../../lib/use-zod-form'
import { allChannelsQuery } from '../../../../features/channels/api'
import { allGroupsQuery } from '../../../../features/customers/api'
import { createGroup } from '../../../../features/customers/group-dialog'
import { variantSearch } from '../../../../features/products/api'
import { variantName } from '../../../../features/products/model'
import { minQtyField, priceListFormSchema } from '../../../../features/price-lists/model'
import type {
  PriceList,
  PriceListForm as Values,
  PriceListInput,
} from '../../../../features/price-lists/model'

type PriceRow = Values['prices'][number]
const errorOf = (field: typeof requiredMoney) => (text: string) =>
  text === '' ? undefined : field.safeParse(text).error?.issues[0].message
const priceColumns: Array<SheetColumn<PriceRow>> = [
  { id: 'name', header: 'Sản phẩm', text: (row) => variantName(row.productTitle, row.title) },
  {
    id: 'basePrice',
    header: 'Giá gốc',
    align: 'right',
    text: (row) => moneyText(row.basePrice),
  },
  {
    id: 'minQty',
    header: 'Từ số lượng',
    align: 'right',
    text: (row) => row.minQty,
    format: (text) => tidyCount(text).replaceAll('.', ''),
    error: errorOf(minQtyField),
  },
  {
    id: 'price',
    header: 'Giá',
    align: 'right',
    className: 'min-w-28',
    text: (row) => row.price,
    format: tidyMoney,
    error: errorOf(requiredMoney),
  },
]

interface PriceListFormProps {
  values: Values
  /** The one being edited. */
  record?: PriceList
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: PriceListInput,
    changes: Partial<PriceListInput>,
    reset: (saved: Values) => void,
    opened: PriceList | undefined,
  ) => void
}

export function PriceListForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: PriceListFormProps) {
  const { data: channels } = useSuspenseQuery(allChannelsQuery)
  const { data: groups } = useSuspenseQuery(allGroupsQuery)
  const canEdit = useCan('discounts.edit')
  const canAddGroup = useCan('settings.edit')
  const [quick, setQuick] = useState(false)
  const {
    register,
    control,
    submit,
    discard,
    getValues,
    setValue,
    formState: { errors, isDirty },
  } = useZodForm({ schema: priceListFormSchema, values, record, serverError: error, onSubmit })
  const assignments = useFieldArray({ control, name: 'assignments' })
  const prices = useFieldArray({ control, name: 'prices' })
  // `fields` doesn't follow typing, and the row labels depend on the quantity.
  const quantities = useWatch({ control, name: 'prices' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-6">
        <FormSection title="Bảng giá">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Tên"
              autoComplete="off"
              error={errors.name?.message}
              {...register('name')}
            />
            <FormNumberField
              label="Thay đổi mọi giá (%)"
              hint="-10 là giảm mọi giá 10%. 0 là giữ giá gốc."
              error={errors.adjustmentBps?.message}
              control={control}
              name="adjustmentBps"
              kind="percent"
              negative
            />
          </div>
        </FormSection>

        <FormSection
          title="Đối tượng áp dụng"
          description="Khi một khách thuộc nhiều bảng giá, bảng có số ưu tiên nhỏ nhất được dùng. Đơn do nhân viên tạo không có kênh."
        >
          {assignments.fields.length === 0 && (
            <p className="text-sm text-muted-foreground">Chưa có ai.</p>
          )}
          {assignments.fields.map((field, index) => (
            <div
              key={field.id}
              className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto]"
            >
              <FormRecordPicker
                label="Khách hàng"
                control={control}
                name={`assignments.${index}.groupId`}
                emptyLabel="Mọi khách"
                options={groups.items}
                create={canAddGroup ? createGroup : undefined}
              />
              <FormSelectField
                label="Kênh bán hàng"
                control={control}
                name={`assignments.${index}.channelId`}
                options={[{ value: '', label: 'Tất cả' }, ...recordOptions(channels.items)]}
              />
              <FormNumberField
                label="Ưu tiên"
                error={errors.assignments?.[index]?.priority?.message}
                control={control}
                name={`assignments.${index}.priority`}
              />
              <Button
                variant="ghost"
                className="justify-self-start sm:mt-5"
                aria-label="Bỏ nhóm khách này"
                onClick={() => assignments.remove(index)}
              >
                <CloseIcon />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            className="justify-self-start"
            onClick={() => assignments.append({ channelId: '', groupId: '', priority: '100' })}
          >
            <PlusIcon />
            Thêm đối tượng
          </Button>
        </FormSection>

        <FormSection
          title="Giá riêng cho từng sản phẩm"
          description="Giá này thay cho phần trăm. Thêm lại cùng biến thể để đặt giá khác khi mua nhiều."
        >
          <SearchPicker
            label="Thêm sản phẩm"
            placeholder="Tên hoặc SKU"
            query={variantSearch}
            items={(page) => page.items}
            option={(variant) => ({
              key: String(variant.id),
              label: variantName(variant.productTitle, variant.title),
              detail: formatMoney(variant.price),
            })}
            onPick={(variant) =>
              prices.append(
                {
                  variantId: variant.id,
                  productTitle: variant.productTitle,
                  title: variant.title,
                  basePrice: variant.price,
                  minQty: quantities.some(({ variantId }) => variantId === variant.id) ? '' : '1',
                  price: '',
                },
                { focusName: `prices.${prices.fields.length}.price` },
              )
            }
          />
          {prices.fields.length > 1 && (
            <Button
              size="sm"
              className="justify-self-start max-md:hidden"
              onClick={() => setQuick(true)}
            >
              Nhập nhanh
            </Button>
          )}
          {quick && (
            <SheetDialog
              title="Nhập nhanh giá riêng"
              columns={priceColumns}
              rows={getValues('prices')}
              rowLabel={(row) => variantName(row.productTitle, row.title)}
              onApply={(index, { minQty, price }) => {
                const options = {
                  shouldDirty: true,
                  shouldValidate: errors.prices !== undefined,
                }
                if (minQty !== undefined) setValue(`prices.${index}.minQty`, minQty, options)
                if (price !== undefined) setValue(`prices.${index}.price`, price, options)
              }}
              onClose={() => setQuick(false)}
            />
          )}
          {prices.fields.length > 0 && (
            <div className="relative -mx-5 overflow-x-auto px-5">
              <table className="stacked-table w-full text-left text-sm md:min-w-[34rem]">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    {['Sản phẩm', 'Giá gốc', 'Từ số lượng', 'Giá'].map((heading) => (
                      <th key={heading} scope="col" className="pr-3 pb-1.5 font-medium">
                        {heading}
                      </th>
                    ))}
                    <th scope="col">
                      <span className="sr-only">Bỏ</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {prices.fields.map((field, index) => {
                    const name = variantName(field.productTitle, field.title)
                    const rowErrors = errors.prices?.[index]
                    return (
                      <tr key={field.id} className="align-top">
                        <th scope="row" className="py-2.5 pr-3 font-medium">
                          {name}
                        </th>
                        <td data-heading="Giá gốc" className="py-2.5 pr-3 tabular-nums">
                          {formatMoney(field.basePrice)}
                        </td>
                        {(
                          [
                            ['minQty', 'Từ số lượng', 'w-24'],
                            ['price', 'Giá', 'w-32'],
                          ] as const
                        ).map(([column, label, width]) => (
                          <td key={column} data-heading={label} className="py-1.5 pr-3">
                            <FormNumberInput
                              aria-label={`${label}, ${name}`}
                              invalid={rowErrors?.[column] !== undefined}
                              className={cn('max-md:w-full', width)}
                              control={control}
                              name={`prices.${index}.${column}`}
                              kind={column === 'price' ? 'money' : 'whole'}
                            />
                            {rowErrors?.[column] && (
                              <p className="mt-1 max-w-36 text-xs text-danger">
                                {rowErrors[column].message}
                              </p>
                            )}
                          </td>
                        ))}
                        <td data-corner className="py-1.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Bỏ ${name}`}
                            onClick={() => prices.remove(index)}
                          >
                            <CloseIcon />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </FormSection>
      </fieldset>
      <FormFooter
        needs="discounts.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}
