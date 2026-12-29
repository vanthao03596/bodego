import { useSuspenseQuery } from '@tanstack/react-query'
import { memo, useState } from 'react'
import { useFieldArray } from 'react-hook-form'
import type { Control } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormSelectField, recordOptions, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormNumberField, FormNumberInput } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { FormRecordPicker } from '../../../../components/record-picker'
import { SearchPicker } from '../../../../components/search-picker'
import type { SheetColumn } from '../../../../components/sheet'
import { SheetDialog, errorOf } from '../../../../components/sheet/dialog'
import { useCan } from '../../../../lib/auth/auth'
import { plainCount } from '../../../../lib/format'
import { formatMoney, moneyText, requiredMoney, tidyMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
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
import { m } from '../../../../lib/text'

type PriceRow = Values['prices'][number]
const priceColumns: Array<SheetColumn<PriceRow>> = [
  {
    id: 'name',
    header: m.product(),
    text: (row) => variantName(row.productTitle, row.title),
  },
  {
    id: 'basePrice',
    header: m.price_lists_original_price(),
    align: 'right',
    text: (row) => moneyText(row.basePrice),
  },
  {
    id: 'minQty',
    header: m.price_lists_from_quantity(),
    align: 'right',
    text: (row) => row.minQty,
    format: plainCount,
    error: errorOf(minQtyField),
  },
  {
    id: 'price',
    header: m.price(),
    align: 'right',
    className: 'min-w-28',
    text: (row) => row.price,
    format: tidyMoney,
    error: errorOf(requiredMoney),
  },
]

interface PriceTableRowProps {
  control: Control<Values, unknown, PriceListInput>
  index: number
  name: string
  basePrice: number
  minQtyError: string | undefined
  priceError: string | undefined
  onRemove: (index: number) => void
}

/** On its own, because the form renders on the first edit of each box, and there can be 2,000 rows. */
const PriceTableRow = memo(function PriceTableRow({
  control,
  index,
  name,
  basePrice,
  minQtyError,
  priceError,
  onRemove,
}: PriceTableRowProps) {
  return (
    <tr className="align-top">
      <th scope="row" className="py-3 pr-3 font-medium">
        {name}
      </th>
      <td data-heading={m.price_lists_original_price()} className="py-3 pr-3 tabular-nums">
        {formatMoney(basePrice)}
      </td>
      {(
        [
          ['minQty', m.price_lists_from_quantity(), 'w-24', minQtyError],
          ['price', m.price(), 'w-32', priceError],
        ] as const
      ).map(([column, label, width, error]) => (
        <td key={column} data-heading={label} className="py-1.5 pr-3">
          <FormNumberInput
            aria-label={`${label}, ${name}`}
            invalid={error !== undefined}
            className={cn('max-md:w-full', width)}
            control={control}
            name={`prices.${index}.${column}`}
            kind={column === 'price' ? 'money' : 'whole'}
          />
          {error && <p className="mt-1 max-w-36 text-xs text-danger">{error}</p>}
        </td>
      ))}
      <td data-corner className="py-2 text-right">
        <Button
          variant="ghost"
          size="sm"
          aria-label={m.remove_name({ name })}
          onClick={() => onRemove(index)}
        >
          <CloseIcon />
        </Button>
      </td>
    </tr>
  )
})

export function PriceListForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, PriceListInput, PriceList>) {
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

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-page">
        <FormSection title={m.price_lists_price_list()}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={m.name()}
              autoComplete="off"
              error={errors.name?.message}
              {...register('name')}
            />
            <FormNumberField
              label={m.price_lists_change_every_price_by()}
              hint={m.price_lists_percentage_hint()}
              control={control}
              name="adjustmentBps"
              kind="percent"
              negative
            />
          </div>
        </FormSection>

        <FormSection
          title={m.price_lists_who_its_for()}
          description={m.price_lists_when_several_price_lists_fit()}
        >
          {assignments.fields.length === 0 && (
            <p className="text-sm text-muted-foreground">{m.price_lists_nobody_yet_sentence()}</p>
          )}
          {assignments.fields.map((field, index) => (
            <div
              key={field.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 max-sm:*:data-[slot=field]:not-nth-3:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto]"
            >
              <FormRecordPicker
                label={m.customer()}
                control={control}
                name={`assignments.${index}.groupId`}
                emptyLabel={m.price_lists_all_customers()}
                options={groups.items}
                create={canAddGroup ? createGroup : undefined}
              />
              <FormSelectField
                label={m.sales_channel()}
                control={control}
                name={`assignments.${index}.channelId`}
                options={[{ value: '', label: m.all() }, ...recordOptions(channels.items)]}
              />
              <FormNumberField
                label={m.price_lists_priority()}
                control={control}
                name={`assignments.${index}.priority`}
              />
              <Button
                variant="ghost"
                className="mt-label"
                aria-label={m.price_lists_remove_this_customer_group()}
                onClick={() => assignments.remove(index)}
              >
                <CloseIcon />
              </Button>
            </div>
          ))}
          <Button
            className="justify-self-start"
            onClick={() => assignments.append({ channelId: '', groupId: '', priority: '100' })}
          >
            <PlusIcon />
            {m.price_lists_add_who_its_for()}
          </Button>
        </FormSection>

        <FormSection
          title={m.price_lists_prices_of_single_products()}
          description={m.price_lists_these_replace_percentage()}
        >
          <SearchPicker
            label={m.add_products()}
            placeholder={m.name_or_sku()}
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
                  // Read here: watching the prices would render every row on each key.
                  minQty: getValues('prices').some(({ variantId }) => variantId === variant.id)
                    ? ''
                    : '1',
                  price: '',
                },
                { focusName: `prices.${prices.fields.length}.price` },
              )
            }
          />
          {prices.fields.length > 1 && (
            <Button className="justify-self-start max-md:hidden" onClick={() => setQuick(true)}>
              {m.quick_entry()}
            </Button>
          )}
          {quick && (
            <SheetDialog
              title={m.price_lists_quick_entry_of_prices()}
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
            <div className="relative -mx-card overflow-x-auto px-card">
              <table className="stacked-table w-full text-left text-sm md:min-w-[34rem]">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    {[
                      m.product(),
                      m.price_lists_original_price(),
                      m.price_lists_from_quantity(),
                      m.price(),
                    ].map((heading) => (
                      <th key={heading} scope="col" className="pr-3 pb-1.5 font-medium">
                        {heading}
                      </th>
                    ))}
                    <th scope="col">
                      <span className="sr-only">{m.remove()}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {prices.fields.map((field, index) => (
                    <PriceTableRow
                      key={field.id}
                      control={control}
                      index={index}
                      name={variantName(field.productTitle, field.title)}
                      basePrice={field.basePrice}
                      minQtyError={errors.prices?.[index]?.minQty?.message}
                      priceError={errors.prices?.[index]?.price?.message}
                      onRemove={prices.remove}
                    />
                  ))}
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
