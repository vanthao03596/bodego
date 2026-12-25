import {
  keepPreviousData,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../components/button'
import { ChoiceField, TextField, TextareaField } from '../../../components/form-fields'
import { CloseIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FormSection, RecordHeader } from '../../../components/record'
import { PickedList, SearchPicker } from '../../../components/search-picker'
import { inputStyles } from '../../../components/styles'
import { toast } from '../../../components/toaster'
import { Spinner } from '../../../components/ui'
import { UnsavedChangesGuard } from '../../../components/unsaved-changes-guard'
import { pageTitle } from '../../../config/app'
import { AddressFields } from '../../../features/customers/address-fields'
import { customerSearch, customersResource } from '../../../features/customers/api'
import { toAddressForm } from '../../../features/customers/model'
import { draftQuote, placeDraft } from '../../../features/orders/api'
import type { Draft } from '../../../features/orders/api'
import { blankDraft, draftFormSchema } from '../../../features/orders/draft'
import { gatewayLabels, gateways, quoteReason } from '../../../features/orders/model'
import type { Quote } from '../../../features/orders/model'
import { variantSearch } from '../../../features/products/api'
import { variantName } from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { useDebounced } from '../../../lib/use-debounced'
import { useZodForm } from '../../../lib/use-zod-form'
import { cn, errorMessage } from '../../../lib/utils'

export const Route = createFileRoute('/_app/orders_/new')({
  head: () => ({ meta: [{ title: pageTitle('New order', 'Orders') }] }),
  component: NewOrderPage,
})

function NewOrderPage() {
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const canEdit = useCanEdit()
  // The draft is stored under this id while it's being entered. Placing it
  // twice, after a lost answer say, gives the same order.
  const [draftId] = useState(() => crypto.randomUUID())
  const place = useMutation(placeDraft(draftId))
  // Stays locked after it's placed, until the navigation away unmounts the form.
  const saving = place.isPending || place.isSuccess

  const {
    register,
    control,
    submit,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: draftFormSchema,
    values: blankDraft,
    onSubmit: (draft) => {
      if (!quote || !priced) return
      place.mutate(
        { draft, total: quote.total },
        {
          onSuccess: async (order) => {
            toast.success(`Placed ${order.number}.`)
            await navigate({
              to: '/orders/$orderId',
              params: { orderId: order.id },
              replace: true,
              ignoreBlocker: true,
            })
          },
        },
      )
    },
  })
  const lines = useFieldArray({ control, name: 'lines', keyName: 'key' })

  // The API works out every price, discount and shipping option, for what's on
  // screen once the typing stops.
  const values = useWatch({ control, compute: (form) => form })
  const current = draftFormSchema.safeParse(values)
  const draftText = current.success ? JSON.stringify(current.data) : null
  const settledText = useDebounced(draftText)
  const settled = settledText === null ? null : (JSON.parse(settledText) as Draft)
  const {
    data: quote,
    error: quoteError,
    isPlaceholderData,
    isFetching,
  } = useQuery({
    ...(settled ? draftQuote(draftId, settled) : { queryKey: ['draft-order'], queryFn: skipToken }),
    enabled: !saving,
    placeholderData: keepPreviousData,
  })
  const priced =
    draftText !== null && draftText === settledText && !isPlaceholderData && !isFetching

  // The chosen method can disappear when the address or the products change.
  const chosen = values.shippingMethodId
  const gone =
    priced && chosen !== null && !quote?.shippingOptions.some(({ methodId }) => methodId === chosen)
  useEffect(() => {
    if (gone) setValue('shippingMethodId', null)
  }, [gone, setValue])

  const pickCustomer = async (id: number, name: string) => {
    setValue('customer', { id, name }, { shouldDirty: true })
    try {
      const customer = await queryClient.fetchQuery(customersResource.queries.detail(id))
      // Someone else may have been picked meanwhile.
      if (getValues('customer')?.id !== id) return
      setValue('email', customer.email ?? '')
      setValue('phone', customer.phone ?? '')
      setValue('address', toAddressForm(customer.address))
    } catch (error) {
      toast.error(`Couldn't load the address: ${errorMessage(error)}`)
    }
  }

  return (
    <div className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/orders" variant="ghost" size="sm" className="-ml-2.5">
            All orders
          </ButtonLink>
        }
        title="New order"
        description="For an order you took by phone, by message or in person."
      />
      <form onSubmit={submit} noValidate>
        <fieldset
          disabled={saving || !canEdit}
          className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        >
          <div className="min-w-0 space-y-6">
            <FormSection title="Products">
              <SearchPicker
                label="Add a product"
                placeholder="Name or SKU"
                query={variantSearch}
                items={({ items }) => items}
                option={(variant) => ({
                  key: String(variant.id),
                  label: variantName(variant.productTitle, variant.title),
                  detail: `${formatMoney(variant.price)}${variant.tracked ? `, ${formatCount(variant.available)} available` : ''}`,
                })}
                exclude={values.lines.map(({ variantId }) => String(variantId))}
                onPick={(variant) =>
                  lines.append(
                    {
                      variantId: variant.id,
                      label: variantName(variant.productTitle, variant.title),
                      quantity: '1',
                    },
                    { shouldFocus: false },
                  )
                }
                error={errors.lines?.message ?? errors.lines?.root?.message}
              />
              {lines.fields.length > 0 && (
                <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
                  {lines.fields.map((line, index) => {
                    const price = quote?.lines.find(({ variantId }) => variantId === line.variantId)
                    return (
                      <li key={line.key} className="flex flex-wrap items-center gap-3 py-3">
                        <div className="min-w-40 flex-1">
                          <p className="font-medium">{line.label}</p>
                          {price && (
                            <p className="text-gray-600 dark:text-gray-400">
                              {formatMoney(price.unitPrice)} each
                              {price.discount > 0 && `, ${formatMoney(price.discount)} off`}
                            </p>
                          )}
                        </div>
                        <input
                          aria-label={`Quantity of ${line.label}`}
                          inputMode="numeric"
                          autoComplete="off"
                          aria-invalid={errors.lines?.[index]?.quantity ? true : undefined}
                          className={cn(inputStyles, 'w-20 text-right aria-invalid:border-red-500')}
                          {...register(`lines.${index}.quantity`)}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove ${line.label}`}
                          onClick={() => lines.remove(index)}
                        >
                          <CloseIcon />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </FormSection>

            <FormSection title="Customer">
              {values.customer ? (
                <PickedList
                  items={[values.customer]}
                  option={({ id, name }) => ({ key: String(id), label: name })}
                  onRemove={() => setValue('customer', null, { shouldDirty: true })}
                />
              ) : (
                <SearchPicker
                  label="Existing customer (optional)"
                  placeholder="Name, email or phone"
                  query={customerSearch}
                  items={({ items }) => items}
                  option={(customer) => ({
                    key: String(customer.id),
                    label: customer.name || customer.email || customer.phone || 'Customer',
                    detail: customer.phone ?? customer.email ?? undefined,
                  })}
                  onPick={(customer) => void pickCustomer(customer.id, customer.name)}
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="Email"
                  type="email"
                  autoComplete="off"
                  error={errors.email?.message}
                  {...register('email')}
                />
                <TextField
                  label="Phone"
                  type="tel"
                  autoComplete="off"
                  error={errors.phone?.message}
                  {...register('phone')}
                />
              </div>
            </FormSection>

            <FormSection title="Delivery address">
              <AddressFields
                register={(field) => register(`address.${field}`)}
                errors={errors.address}
              />
            </FormSection>
          </div>

          <div className="min-w-0 space-y-6">
            <FormSection title="Shipping and payment">
              <Controller
                control={control}
                name="shippingMethodId"
                render={({ field }) => (
                  <ShippingOptions
                    quote={values.lines.length > 0 ? quote : undefined}
                    value={field.value}
                    onValueChange={field.onChange}
                  />
                )}
              />
              <Controller
                control={control}
                name="paymentMethod"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label="Customer pays by"
                    options={gateways}
                    labels={gatewayLabels}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
              <TextField
                label="Discount code"
                autoComplete="off"
                spellCheck={false}
                {...register('codes')}
              />
              {values.codes.trim() !== '' &&
                quote?.codes
                  .filter(({ applied }) => !applied)
                  .map(({ code, reason }) => (
                    <p
                      key={code}
                      role="status"
                      className="text-xs text-amber-800 dark:text-amber-300"
                    >
                      {code}: {quoteReason(reason)}
                    </p>
                  ))}
              <TextareaField
                label="Note"
                rows={2}
                error={errors.note?.message}
                {...register('note')}
              />
            </FormSection>

            <FormSection title="Total">
              {quote && values.lines.length > 0 && (
                <Totals quote={quote} className={cn(!priced && 'opacity-60')} />
              )}
              {(place.error ?? quoteError) && (
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                  {errorMessage(place.error ?? quoteError)}
                </p>
              )}
              {canEdit && (
                <Button
                  type="submit"
                  variant="primary"
                  // Without products the form itself says what's missing.
                  disabled={saving || (current.success && (!priced || !!quote?.needsShipping))}
                >
                  {saving && <Spinner className="size-3.5" />}
                  {saving ? 'Placing' : 'Place order'}
                </Button>
              )}
            </FormSection>
          </div>
        </fieldset>
        <UnsavedChangesGuard dirty={isDirty} saving={saving} />
      </form>
    </div>
  )
}

function ShippingOptions({
  quote,
  value,
  onValueChange,
}: {
  quote: Quote | undefined
  value: number | null
  onValueChange: (value: number) => void
}) {
  if (!quote || (quote.shippingOptions.length === 0 && !quote.needsShipping)) {
    return (
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {quote ? 'Nothing here has to be shipped.' : 'Add products to see the shipping methods.'}
      </p>
    )
  }
  if (quote.shippingOptions.length === 0) {
    return (
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Nothing delivers to this address. Check the city, or the shipping settings.
      </p>
    )
  }
  return (
    <fieldset className="grid gap-2 text-sm">
      <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-400">
        Shipping method
      </legend>
      {quote.shippingOptions.map(({ methodId, name, price }) => (
        <label key={methodId} className="flex items-center gap-2">
          <input
            type="radio"
            name="shipping-method"
            checked={value === methodId}
            onChange={() => onValueChange(methodId)}
            className="size-4 accent-blue-600"
          />
          <span className="flex-1">{name}</span>
          <span className="tabular-nums">{price === 0 ? 'Free' : formatMoney(price)}</span>
        </label>
      ))}
    </fieldset>
  )
}

function Totals({ quote, className }: { quote: Quote; className?: string }) {
  const rows = [
    ['Subtotal', quote.subtotal],
    ...(quote.discountTotal > 0 ? ([['Discounts', -quote.discountTotal]] as const) : []),
    ['Shipping', quote.shippingTotal],
    ['Tax', quote.taxTotal],
  ] as const
  return (
    <dl className={cn('grid gap-2 text-sm transition-opacity', className)}>
      {rows.map(([label, amount]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt>{label}</dt>
          <dd className="tabular-nums">{formatMoney(amount)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 text-base font-semibold">
        <dt>Total</dt>
        <dd className="tabular-nums">{formatMoney(quote.total)}</dd>
      </div>
    </dl>
  )
}
