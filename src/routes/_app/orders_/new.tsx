import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import {
  keepPreviousData,
  skipToken,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import {
  FormCheckboxField,
  FormChoiceField,
  FormSelectField,
  RecordField,
  SelectField,
  TextField,
  TextareaField,
} from '../../../components/form-fields'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, FormSection, RecordHeader, RecordPending } from '../../../components/record'
import { Row } from '../../../components/rows'
import { PickedList, SearchPicker } from '../../../components/search-picker'
import { toast } from '../../../components/toaster'
import { BusyLabel } from '../../../components/ui'
import { UnsavedChangesGuard } from '../../../components/unsaved-changes-guard'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { AddressFields } from '../../../features/customers/address-fields'
import { customerSearch, customersResource } from '../../../features/customers/api'
import { createCustomer } from '../../../features/customers/customer-dialog'
import {
  addressLines,
  customerName,
  hasPlace,
  isSameAddress,
  toAddressForm,
  toPhoneForm,
} from '../../../features/customers/model'
import type { AddressForm, Customer } from '../../../features/customers/model'
import { allLocationsQuery } from '../../../features/inventory/api'
import { deleteDraft, draftQuote, draftsResource, placeDraft } from '../../../features/orders/api'
import type { Draft } from '../../../features/orders/api'
import {
  blankDraft,
  draftFormSchema,
  missingFromDraft,
  toDraftForm,
} from '../../../features/orders/draft'
import { gatewayLabels, gateways, quoteReason } from '../../../features/orders/model'
import type { Quote, SavedDraft } from '../../../features/orders/model'
import type { ManualDiscountForm } from '../../../features/orders/draft'
import { variantName } from '../../../features/products/model'
import type { VariantRow } from '../../../features/products/model'
import { VariantPicker } from '../../../features/products/variant-picker'
import { languageOptions } from '../../../features/regional/api'
import { useCan } from '../../../lib/auth/auth'
import { formatList, taxName } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { shopRegion } from '../../../lib/region'
import { loadQuery } from '../../../lib/route-loading'
import { useDebounced } from '../../../lib/use-debounced'
import { useZodForm } from '../../../lib/use-zod-form'
import { cn, errorMessage } from '../../../lib/utils'
import { DraftLine } from './-components/draft-line'
import { AddManualDiscount, ManualDiscountFields } from './-components/manual-discount'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/orders_/new')({
  /** A draft to go on with, or a customer's cart to start from. */
  validateSearch: z.object({ draft: z.uuid().optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ draft: search.draft }),
  loader: async ({ context: { queryClient }, deps: { draft } }) => {
    const [saved] = await Promise.all([
      // Always the latest: it's saved while someone types.
      draft === undefined
        ? null
        : queryClient.fetchQuery({ ...draftsResource.queries.detail(draft), staleTime: 0 }),
      loadQuery(queryClient, allChannelsQuery),
      loadQuery(queryClient, allLocationsQuery),
    ])
    if (saved?.lines.length === 0) throw notFound()
    return saved
  },
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.orders_draft_not_found()}
      description={m.orders_it_may_have_been_placed()}
      action={<ButtonLink to="/drafts">{m.drafts_and_carts()}</ButtonLink>}
    />
  ),
  head: () => ({ meta: [{ title: pageTitle(m.create_order(), m.orders()) }] }),
  component: NewOrderPage,
})

function NewOrderPage() {
  const saved = Route.useLoaderData()
  // Another draft is another form.
  return <NewOrder key={saved?.id ?? 'new'} saved={saved} />
}

function NewOrder({ saved: loaded }: { saved: SavedDraft | null }) {
  // What it started with. Loading it again must not undo what's typed since.
  const [saved] = useState(loaded)
  const cart = saved !== null && !saved.draft
  // Only looking at a customer's cart doesn't make a draft of it.
  const [started, setStarted] = useState(!cart)
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const canEdit = useCan('orders.edit')
  const canAddCustomer = useCan('customers.edit')
  // The draft is stored under this id while it's being entered. Placing it
  // twice, after a lost answer say, gives the same order.
  // A customer's cart stays theirs: staff work on a copy.
  const [draftId] = useState(() => (saved?.draft ? saved.id : crypto.randomUUID()))
  const place = useMutation(placeDraft(draftId))
  // Stays locked after it's placed, until the navigation away unmounts the form.
  const saving = place.isPending || place.isSuccess
  // No more prices from then on, also when the window gets the focus again.
  const deletion = deleteDraft(draftId)
  const deleting = useMutationState({
    filters: { mutationKey: deletion.mutationKey },
    select: ({ state }) => state.status === 'pending' || state.status === 'success',
  }).includes(true)

  const {
    register,
    control,
    submit,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: draftFormSchema,
    values: saved ? toDraftForm(saved) : blankDraft(),
    onSubmit: (draft) => {
      if (!quote || !priced) return
      place.mutate(
        { draft, total: quote.total },
        {
          onSuccess: async (order) => {
            toast.success(m.orders_created_order({ number: order.number }))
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
    enabled: !saving && !deleting && started && canEdit,
    placeholderData: keepPreviousData,
  })
  const priced =
    draftText !== null && draftText === settledText && !isPlaceholderData && !isFetching

  // Every price that comes back means that the draft was saved.
  const stored = priced && quote !== undefined && !quoteError

  // Starts with the cheapest method, and looks again when the address or the
  // products change, until staff choose one themselves.
  const [picked, setPicked] = useState(saved !== null && saved.shippingMethodId !== null)
  const chosen = values.shippingMethodId
  const chosenFor = useRef<string | null>(null)
  useEffect(() => {
    if (!priced || !quote || quoteError || !settled) return
    const options = quote.shippingOptions
    const gone = chosen !== null && !options.some(({ methodId }) => methodId === chosen)
    // Once for each address and list: a price can depend on the method that's chosen.
    const { address, lines: ordered, channelId, pickupLocationId } = settled
    const reason = JSON.stringify([address, ordered, channelId, pickupLocationId])
    if (!gone && ((picked && chosen !== null) || chosenFor.current === reason)) return
    chosenFor.current = reason
    const cheapest = options.reduce<(typeof options)[number] | null>(
      (best, option) => (best === null || option.price < best.price ? option : best),
      null,
    )
    const next = cheapest?.methodId ?? null
    if (next !== chosen) setValue('shippingMethodId', next)
  }, [priced, quote, quoteError, settled, chosen, picked, setValue])

  const quantities = new Map<number, number>()
  for (const { variantId, quantity } of values.lines) {
    quantities.set(variantId, (quantities.get(variantId) ?? 0) + (Number(quantity) || 0))
  }
  const short =
    quote?.lines.some(
      ({ variantId, available }) =>
        available !== null && (quantities.get(variantId) ?? 0) > available,
    ) ?? false
  // Without products the form itself says what's missing.
  const missing = current.success && quote ? missingFromDraft(current.data, quote) : []

  const customerId = values.customer?.id
  const { data: customer } = useQuery({
    ...customersResource.queries.detail(customerId ?? 0),
    enabled: customerId !== undefined,
  })
  const addresses = customer?.addresses ?? []

  const setAddress = (name: 'address' | 'billing', fields: Partial<AddressForm>) =>
    setValue(name, { ...getValues(name), ...fields }, { shouldDirty: true })

  const setDiscount = (
    name: 'discount' | `lines.${number}.discount`,
    discount: ManualDiscountForm | null,
  ) => setValue(name, discount, { shouldDirty: true })

  const shopLanguage = shopRegion().region.language
  /** What staff typed before they picked the customer stays, here and for the address. */
  const fillContact = ({ email, phone, language }: Customer) => {
    if (!getValues('email')) setValue('email', email ?? '')
    if (!getValues('phone')) setValue('phone', toPhoneForm(phone))
    if (language && getValues('language') === shopLanguage) setValue('language', language)
  }

  const pickCustomer = async (id: number, name: string) => {
    setValue('customer', { id, name }, { shouldDirty: true })
    try {
      const customer = await queryClient.fetchQuery(customersResource.queries.detail(id))
      // Someone else may have been picked meanwhile.
      if (getValues('customer')?.id !== id) return
      fillContact(customer)
      const typed = getValues('address')
      if (!hasPlace(typed)) {
        const saved = toAddressForm(customer.addresses[0] ?? null)
        const { first_name, last_name } = typed.first_name || typed.last_name ? typed : saved
        setValue('address', { ...saved, first_name, last_name, phone: typed.phone || saved.phone })
      }
    } catch (error) {
      toast.error(m.orders_couldnt_load_addresses({ error: errorMessage(error) }))
    }
  }

  /** What came with the customer goes with them. What staff typed over it stays. */
  const removeCustomer = () => {
    setValue('customer', null, { shouldDirty: true })
    if (!customer) return
    const { email, phone, language, address } = getValues()
    if (email === (customer.email ?? '')) setValue('email', '')
    if (phone === toPhoneForm(customer.phone)) setValue('phone', '')
    if (language === customer.language) setValue('language', shopLanguage)
    if (addresses.some((saved) => isSameAddress(toAddressForm(saved), address))) {
      setValue('address', toAddressForm(null))
    } else if (
      address.last_name === (customer.lastName ?? '') &&
      address.first_name === (customer.firstName ?? '')
    ) {
      setValue('address', { ...address, last_name: '', first_name: '' })
    }
  }

  const pickNewCustomer = (customer: Customer) => {
    setValue('customer', { id: customer.id, name: customerName(customer) }, { shouldDirty: true })
    fillContact(customer)
    // There's no saved address yet.
    if (!getValues('address.last_name') && !getValues('address.first_name')) {
      setValue('address.last_name', customer.lastName ?? '')
      setValue('address.first_name', customer.firstName ?? '')
    }
  }

  const addVariant = (variant: VariantRow) => {
    // One with a note is another thing: the next one may need another engraving. And the next one
    // may not have the scratch that money was taken off for.
    const index = getValues('lines').findIndex(
      ({ variantId, note, properties, discount }) =>
        variantId === variant.id && !note && !properties && !discount,
    )
    if (index >= 0) {
      const quantity = Number(getValues(`lines.${index}.quantity`)) || 0
      setValue(`lines.${index}.quantity`, String(quantity + 1), {
        shouldDirty: true,
        shouldValidate: true,
      })
      return
    }
    lines.append(
      {
        variantId: variant.id,
        imageId: variant.imageId,
        label: variantName(variant.productTitle, variant.title),
        quantity: '1',
        note: '',
        properties: null,
        discount: null,
      },
      { shouldFocus: false },
    )
  }

  const { data: channels } = useSuspenseQuery(allChannelsQuery)
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const pickupLocations = locations.items.filter(
    ({ id, pickup }) => pickup || id === values.pickupLocationId,
  )
  const collected = values.pickupLocationId !== null

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          saved ? (
            <BackLink to="/drafts">{m.drafts_and_carts()}</BackLink>
          ) : (
            <BackLink to="/orders">{m.orders_all_orders()}</BackLink>
          )
        }
        title={cart ? m.orders_abandoned_cart() : saved ? m.orders_draft() : m.create_order()}
        description={cart ? m.orders_customer_put_these() : m.orders_for_orders_by_phone()}
        actions={
          cart
            ? !started &&
              canEdit && (
                <Button variant="primary" onClick={() => setStarted(true)}>
                  {m.orders_create_order_from_this_cart()}
                </Button>
              )
            : saved && (
                <DeleteButton
                  needs="orders.edit"
                  name={m.orders_this_draft()}
                  description={m.this_cant_be_undone()}
                  mutation={deletion}
                  queryKey={draftsResource.keys.detail(saved.id)}
                  leave={() => navigate({ to: '/drafts', replace: true, ignoreBlocker: true })}
                />
              )
        }
      />
      <form onSubmit={submit} noValidate>
        <fieldset
          disabled={saving || !canEdit || !started}
          className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
        >
          <div className="min-w-0 space-y-page">
            <FormSection title={m.products()}>
              <Controller
                control={control}
                name="channelId"
                render={({ field: { onChange, ...field } }) => (
                  <RecordField
                    label={m.sales_channel()}
                    hint={m.orders_uses_this_channels_prices()}
                    emptyLabel={m.none()}
                    options={channels.items}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
              <VariantPicker
                label={m.add_products()}
                channelId={values.channelId}
                onPick={addVariant}
                error={errors.lines?.message ?? errors.lines?.root?.message}
              />
              {lines.fields.length > 0 && (
                <ul className="divide-y divide-divider text-sm">
                  {lines.fields.map((line, index) => {
                    // The same product can be in there twice, with another engraving say.
                    const same = quote?.lines.filter(
                      ({ variantId }) => variantId === line.variantId,
                    )
                    const price = same?.includes(quote!.lines[index])
                      ? quote!.lines[index]
                      : same?.[0]
                    return (
                      <DraftLine
                        key={line.key}
                        line={line}
                        price={price}
                        wanted={quantities.get(line.variantId) ?? 0}
                        control={control}
                        index={index}
                        quantityInvalid={errors.lines?.[index]?.quantity !== undefined}
                        register={register}
                        noteError={errors.lines?.[index]?.note?.message}
                        onDiscount={(discount) => setDiscount(`lines.${index}.discount`, discount)}
                        onRemove={() => lines.remove(index)}
                      />
                    )
                  })}
                </ul>
              )}
              {priced && quote && !quote.oneLocation && !short && (
                <p role="status" className="text-sm text-warning">
                  {m.orders_several_locations()}
                </p>
              )}
            </FormSection>

            <FormSection title={m.customer()}>
              {values.customer ? (
                <PickedList
                  items={[values.customer]}
                  option={({ id, name }) => ({ key: String(id), label: name })}
                  onRemove={removeCustomer}
                />
              ) : (
                <SearchPicker
                  label={m.orders_existing_customer_optional()}
                  placeholder={m.name_email_or_phone_number()}
                  query={customerSearch}
                  items={({ items }) => items}
                  option={(customer) => ({
                    key: String(customer.id),
                    label:
                      customer.name ||
                      customer.email ||
                      toPhoneForm(customer.phone) ||
                      m.customer(),
                    detail: toPhoneForm(customer.phone) || customer.email || undefined,
                  })}
                  onPick={(customer) => void pickCustomer(customer.id, customer.name)}
                  create={
                    canAddCustomer ? { ...createCustomer, onPick: pickNewCustomer } : undefined
                  }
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
                  label={m.phone_number()}
                  type="tel"
                  autoComplete="off"
                  error={errors.phone?.message}
                  {...register('phone')}
                />
                <FormSelectField
                  label={m.orders_customers_language()}
                  hint={m.orders_for_this_orders_emails()}
                  options={languageOptions}
                  control={control}
                  name="language"
                />
              </div>
            </FormSection>

            <FormSection title={m.delivery()}>
              {pickupLocations.length > 0 && (
                <Controller
                  control={control}
                  name="pickupLocationId"
                  render={({ field: { onChange, ...field } }) => (
                    <RecordField
                      label={m.orders_how_they_get_it()}
                      emptyLabel={m.orders_delivery_to_address()}
                      options={pickupLocations.map(({ id, name }) => ({
                        id,
                        name: m.orders_customer_picks_up_at({ name }),
                      }))}
                      onValueChange={onChange}
                      {...field}
                    />
                  )}
                />
              )}
              {!collected && (
                <>
                  {addresses.length > 1 && (
                    <SelectField
                      label={m.orders_saved_address()}
                      options={[
                        { value: '-1', label: m.orders_another_address(), disabled: true },
                        ...addresses.map((address, index) => ({
                          value: String(index),
                          label: addressLines(address).join(', '),
                        })),
                      ]}
                      value={String(
                        addresses.findIndex((address) =>
                          isSameAddress(toAddressForm(address), values.address),
                        ),
                      )}
                      onValueChange={(index) =>
                        setValue('address', toAddressForm(addresses[Number(index)]), {
                          shouldDirty: true,
                        })
                      }
                    />
                  )}
                  <AddressFields
                    register={(field) => register(`address.${field}`)}
                    errors={errors.address}
                    value={values.address}
                    onChange={(fields) => {
                      setAddress('address', fields)
                      // Whoever sends an address with a number can be reached there.
                      if (fields.phone && !getValues('phone')) setValue('phone', fields.phone)
                    }}
                  />
                </>
              )}
            </FormSection>

            <FormSection title={m.orders_billing_address()}>
              <FormCheckboxField
                label={
                  collected ? m.orders_no_billing_address() : m.orders_same_as_delivery_address()
                }
                control={control}
                name="sameBilling"
              />
              {!values.sameBilling && (
                <AddressFields
                  register={(field) => register(`billing.${field}`)}
                  errors={errors.billing}
                  value={values.billing}
                  onChange={(fields) => setAddress('billing', fields)}
                />
              )}
            </FormSection>
          </div>

          <div className="min-w-0 space-y-page">
            <FormSection title={m.orders_shipping_and_payment()}>
              {!collected && started && (
                <Controller
                  control={control}
                  name="shippingMethodId"
                  render={({ field }) => (
                    <ShippingOptions
                      quote={values.lines.length > 0 ? quote : undefined}
                      addressed={!current.success || current.data.address !== null}
                      value={field.value}
                      onValueChange={(methodId) => {
                        setPicked(true)
                        field.onChange(methodId)
                      }}
                    />
                  )}
                />
              )}
              <FormChoiceField
                label={m.orders_customer_pays_by()}
                options={gateways}
                labels={gatewayLabels}
                control={control}
                name="paymentMethod"
              />
              <TextField
                label={m.orders_discount_code()}
                autoComplete="off"
                spellCheck={false}
                {...register('codes')}
              />
              {values.codes.trim() !== '' &&
                quote?.codes
                  .filter(({ applied }) => !applied)
                  .map(({ code, reason }) => (
                    <p key={code} role="status" className="text-xs text-warning">
                      {code}: {quoteReason(reason)}
                    </p>
                  ))}
              <AddManualDiscount
                control={control}
                name="discount"
                onChange={(discount) => setDiscount('discount', discount)}
              />
              <ManualDiscountFields
                control={control}
                register={register}
                name="discount"
                onChange={(discount) => setDiscount('discount', discount)}
              />
              <TextareaField
                label={m.note()}
                rows={2}
                error={errors.note?.message}
                {...register('note')}
              />
            </FormSection>

            <FormSection title={m.total()}>
              {quote && values.lines.length > 0 && (
                <Totals quote={quote} className={cn(!priced && 'opacity-60')} />
              )}
              {(place.error ?? quoteError) && (
                <p role="alert" className="text-sm text-danger">
                  {errorMessage(place.error ?? quoteError)}
                </p>
              )}
              {canEdit && (
                <Button
                  type="submit"
                  variant="primary"
                  aria-describedby={missing.length > 0 ? 'missing' : undefined}
                  disabled={saving || (current.success && (!priced || missing.length > 0))}
                >
                  <BusyLabel busy={saving}>{m.place_order()}</BusyLabel>
                </Button>
              )}
              {canEdit && started && missing.length > 0 && (
                <p id="missing" role="status" className="text-sm">
                  {m.orders_still_needed_to_place_order({ parts: formatList(missing) })}
                </p>
              )}
              {stored && !saving && (
                <p role="status" className="text-xs text-muted-foreground">
                  {m.orders_saved_you_can_continue_later()}{' '}
                  <Link to="/drafts" className="text-link hover:underline">
                    {m.drafts_and_carts()}
                  </Link>
                  .
                </p>
              )}
            </FormSection>
          </div>
        </fieldset>
        <UnsavedChangesGuard dirty={isDirty && !stored} saving={saving} />
      </form>
    </div>
  )
}

function ShippingOptions({
  quote,
  addressed,
  value,
  onValueChange,
}: {
  quote: Quote | undefined
  addressed: boolean
  value: number | null
  onValueChange: (value: number) => void
}) {
  if (!quote || (quote.shippingOptions.length === 0 && !quote.needsShipping)) {
    return (
      <p className="text-sm text-muted-foreground">
        {quote
          ? m.orders_nothing_in_order_needs_shipping()
          : m.orders_add_products_to_see_shipping()}
      </p>
    )
  }
  if (quote.shippingOptions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {addressed
          ? m.orders_no_shipping_method_reaches()
          : m.orders_enter_delivery_address_to_see()}
      </p>
    )
  }
  return (
    <Field>
      <FieldLabel>{m.orders_shipping_method()}</FieldLabel>
      <RadioGroup
        value={value === null ? null : String(value)}
        onValueChange={(next) => next !== null && onValueChange(Number(next))}
      >
        {quote.shippingOptions.map(({ methodId, name, price }) => (
          <label data-slot="label" key={methodId}>
            <Radio value={String(methodId)}>
              <RadioIndicator />
            </Radio>
            <span className="flex-1">{name}</span>
            <span className="tabular-nums">
              {price === 0 ? m.orders_free() : formatMoney(price)}
            </span>
          </label>
        ))}
      </RadioGroup>
    </Field>
  )
}

function Totals({ quote, className }: { quote: Quote; className?: string }) {
  const discounts = quote.discountTotal - quote.manualTotal
  const rows = [
    [m.subtotal(), quote.subtotal],
    ...(discounts > 0 ? ([[m.orders_discounts(), -discounts]] as const) : []),
    ...(quote.manualTotal > 0 ? ([[m.orders_manual_discount(), -quote.manualTotal]] as const) : []),
    [m.shipping(), quote.needsShipping ? null : quote.shippingTotal],
    ...(quote.taxTotal > 0 && !quote.taxIncluded ? ([[m.tax(), quote.taxTotal]] as const) : []),
  ] as const
  return (
    <dl className={cn('grid gap-2 text-sm transition-opacity', className)}>
      {rows.map(([label, amount]) => (
        <Row
          key={label}
          label={label}
          value={amount === null ? m.orders_not_chosen() : formatMoney(amount)}
        />
      ))}
      <Row label={m.total()} value={formatMoney(quote.total)} strong className="text-base" />
      {quote.taxTotal > 0 && quote.taxIncluded && (
        <Row
          label={m.orders_includes_tax({ tax: taxName() })}
          value={formatMoney(quote.taxTotal)}
        />
      )}
    </dl>
  )
}
