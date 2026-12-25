import { useSuspenseQuery } from '@tanstack/react-query'
import { useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../components/button'
import { SelectField, TextField } from '../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../components/icons'
import { FormFooter, FormSection } from '../../components/record'
import { SearchPicker } from '../../components/search-picker'
import { inputStyles } from '../../components/styles'
import { useCanEdit } from '../../lib/auth/auth'
import { formatMoney } from '../../lib/money'
import { useZodForm } from '../../lib/use-zod-form'
import { cn } from '../../lib/utils'
import { allChannelsQuery } from '../channels/api'
import { allGroupsQuery } from '../customers/api'
import { variantSearch } from '../products/api'
import { variantName } from '../products/model'
import { priceListFormSchema } from './model'
import type { PriceListForm as Values, PriceListInput } from './model'

interface PriceListFormProps {
  values: Values
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: PriceListInput,
    changes: Partial<PriceListInput>,
    reset: (saved: Values) => void,
  ) => void
}

export function PriceListForm({
  values,
  submitLabel,
  saving,
  error,
  onSubmit,
}: PriceListFormProps) {
  const { data: channels } = useSuspenseQuery(allChannelsQuery)
  const { data: groups } = useSuspenseQuery(allGroupsQuery)
  const canEdit = useCanEdit()
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({ schema: priceListFormSchema, values, serverError: error, onSubmit })
  const assignments = useFieldArray({ control, name: 'assignments' })
  const prices = useFieldArray({ control, name: 'prices' })
  // `fields` doesn't follow typing, and the row labels depend on the quantity.
  const quantities = useWatch({ control, name: 'prices' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-6">
        <FormSection title="Price list">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Name"
              autoComplete="off"
              error={errors.name?.message}
              {...register('name')}
            />
            <TextField
              label="Change every price by (%)"
              autoComplete="off"
              hint="-10 makes everything 10% cheaper. 0 keeps the normal prices."
              error={errors.adjustmentBps?.message}
              {...register('adjustmentBps')}
            />
          </div>
        </FormSection>

        <FormSection
          title="Who gets it"
          description="When several lists apply to a customer, the one with the lowest priority number is used. Orders that staff enter have no channel."
        >
          {assignments.fields.length === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400">Nobody yet.</p>
          )}
          {assignments.fields.map((field, index) => (
            <div
              key={field.id}
              className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto]"
            >
              <SelectField label="Customers" {...register(`assignments.${index}.groupId`)}>
                <option value="">Everyone</option>
                {groups.items.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Sales channel" {...register(`assignments.${index}.channelId`)}>
                <option value="">Any</option>
                {channels.items.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Priority"
                inputMode="numeric"
                autoComplete="off"
                error={errors.assignments?.[index]?.priority?.message}
                {...register(`assignments.${index}.priority`)}
              />
              <Button
                variant="ghost"
                className="justify-self-start sm:mt-5"
                aria-label="Remove these customers"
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
            Add customers
          </Button>
        </FormSection>

        <FormSection
          title="Prices for single products"
          description="These replace the percentage. Add a variant again to give another price from a larger quantity."
        >
          <SearchPicker
            label="Add a product"
            placeholder="Title or SKU"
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
          {prices.fields.length > 0 && (
            <div className="relative -mx-5 overflow-x-auto px-5">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="text-xs text-gray-600 dark:text-gray-400">
                  <tr>
                    {['Product', 'Normal price', 'From quantity', 'Price'].map((heading) => (
                      <th key={heading} scope="col" className="pr-3 pb-1.5 font-medium">
                        {heading}
                      </th>
                    ))}
                    <th scope="col">
                      <span className="sr-only">Remove</span>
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
                        <td className="py-2.5 pr-3 tabular-nums">{formatMoney(field.basePrice)}</td>
                        {(
                          [
                            ['minQty', 'From quantity', 'w-24'],
                            ['price', 'Price', 'w-32'],
                          ] as const
                        ).map(([column, label, width]) => (
                          <td key={column} className="py-1.5 pr-3">
                            <input
                              aria-label={`${label}, ${name}`}
                              aria-invalid={rowErrors?.[column] ? true : undefined}
                              inputMode="numeric"
                              autoComplete="off"
                              className={cn(inputStyles, 'aria-invalid:border-red-500', width)}
                              {...register(`prices.${index}.${column}`)}
                            />
                            {rowErrors?.[column] && (
                              <p className="mt-1 max-w-36 text-xs text-red-600 dark:text-red-400">
                                {rowErrors[column].message}
                              </p>
                            )}
                          </td>
                        ))}
                        <td className="py-1.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${name}`}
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
      <FormFooter dirty={isDirty} saving={saving} error={error} submitLabel={submitLabel} />
    </form>
  )
}
