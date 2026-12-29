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
  FormSelectField,
  ChoiceField,
  RecordField,
  SelectField,
  TextField,
  TextareaField,
} from '../../../components/form-fields'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, FormSection, RecordHeader, RecordPending } from '../../../components/record'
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
import { Swatch } from '../../../features/colors/swatch'
import { variantSearch } from '../../../features/products/api'
import { Thumbnail } from '../../../features/products/thumbnail'
import { variantName } from '../../../features/products/model'
import type { VariantRow } from '../../../features/products/model'
import { languageOptions } from '../../../features/regional/api'
import { useCan } from '../../../lib/auth/auth'
import { formatCount, formatList, taxName } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { shopRegion } from '../../../lib/region'
import { loadQuery } from '../../../lib/route-loading'
import { useDebounced } from '../../../lib/use-debounced'
import { useZodForm } from '../../../lib/use-zod-form'
import { cn, errorMessage } from '../../../lib/utils'
import { DraftLine } from './-components/draft-line'
import { t } from '../../../lib/text'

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
      title={t('Không tìm thấy đơn nháp')}
      description={t('Có thể đơn đã được đặt hoặc đã bị xóa.')}
      action={<ButtonLink to="/drafts">{t('Đơn nháp và giỏ hàng')}</ButtonLink>}
    />
  ),
  head: () => ({ meta: [{ title: pageTitle(t('Tạo đơn hàng'), t('Đơn hàng')) }] }),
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
            toast.success(t('Đã tạo đơn {number}.', { number: order.number }))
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
      toast.error(t('Không tải được địa chỉ: {error}', { error: errorMessage(error) }))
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
    // One with a note is another thing: the next one may need another engraving.
    const index = getValues('lines').findIndex(
      ({ variantId, note, properties }) => variantId === variant.id && !note && !properties,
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
            <ButtonLink to="/drafts" variant="ghost" size="sm" className="flush-l">
              {t('Đơn nháp và giỏ hàng')}
            </ButtonLink>
          ) : (
            <ButtonLink to="/orders" variant="ghost" size="sm" className="flush-l">
              {t('Tất cả đơn hàng')}
            </ButtonLink>
          )
        }
        title={cart ? t('Giỏ hàng bỏ dở // one') : saved ? t('Đơn nháp // one') : t('Tạo đơn hàng')}
        description={
          cart
            ? t('Khách đã thêm hàng vào giỏ nhưng chưa đặt.')
            : t('Dành cho đơn khách đặt qua điện thoại, tin nhắn hoặc tại cửa hàng.')
        }
        actions={
          cart
            ? !started &&
              canEdit && (
                <Button variant="primary" onClick={() => setStarted(true)}>
                  {t('Tạo đơn từ giỏ này')}
                </Button>
              )
            : saved && (
                <DeleteButton
                  needs="orders.edit"
                  name={t('đơn nháp này')}
                  description={t('Không thể hoàn tác thao tác này.')}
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
            <FormSection title={t('Sản phẩm')}>
              <Controller
                control={control}
                name="channelId"
                render={({ field: { onChange, ...field } }) => (
                  <RecordField
                    label={t('Kênh bán hàng // one')}
                    hint={t(
                      'Áp dụng giá của kênh này, và chỉ đặt được sản phẩm đang bán trên kênh.',
                    )}
                    emptyLabel={t('Không có')}
                    options={channels.items}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
              <SearchPicker
                label={t('Thêm sản phẩm')}
                placeholder={t('Tên hoặc SKU')}
                query={(q) => variantSearch(q, values.channelId)}
                items={({ items }) => items}
                option={(variant) => ({
                  key: String(variant.id),
                  label: variantName(variant.productTitle, variant.title),
                  picture: (
                    <>
                      <Thumbnail imageId={variant.imageId} />
                      {variant.color && <Swatch color={variant.color} />}
                    </>
                  ),
                  detail: `${formatMoney(variant.price)}${variant.tracked ? t(', còn {count}', { count: formatCount(variant.available) }) : ''}`,
                })}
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
                        note={register(`lines.${index}.note`)}
                        noteError={errors.lines?.[index]?.note?.message}
                        onRemove={() => lines.remove(index)}
                      />
                    )
                  })}
                </ul>
              )}
              {priced && quote && !quote.inStock && !short && (
                <p role="status" className="text-sm text-warning">
                  {t(
                    'Không địa điểm nào có đủ tất cả sản phẩm này. Hãy chuyển kho trước, hoặc tách thành nhiều đơn.',
                  )}
                </p>
              )}
            </FormSection>

            <FormSection title={t('Khách hàng // one')}>
              {values.customer ? (
                <PickedList
                  items={[values.customer]}
                  option={({ id, name }) => ({ key: String(id), label: name })}
                  onRemove={removeCustomer}
                />
              ) : (
                <SearchPicker
                  label={t('Khách hàng có sẵn (không bắt buộc)')}
                  placeholder={t('Tên, email hoặc số điện thoại')}
                  query={customerSearch}
                  items={({ items }) => items}
                  option={(customer) => ({
                    key: String(customer.id),
                    label:
                      customer.name ||
                      customer.email ||
                      toPhoneForm(customer.phone) ||
                      t('Khách hàng // one'),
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
                  label={t('Số điện thoại')}
                  type="tel"
                  autoComplete="off"
                  error={errors.phone?.message}
                  {...register('phone')}
                />
                <FormSelectField
                  label={t('Ngôn ngữ của khách')}
                  hint={t('Dùng cho email và trang thanh toán của đơn này.')}
                  options={languageOptions}
                  control={control}
                  name="language"
                  error={errors.language?.message}
                />
              </div>
            </FormSection>

            <FormSection title={t('Giao hàng')}>
              {pickupLocations.length > 0 && (
                <Controller
                  control={control}
                  name="pickupLocationId"
                  render={({ field: { onChange, ...field } }) => (
                    <RecordField
                      label={t('Cách nhận hàng')}
                      emptyLabel={t('Giao tận nơi')}
                      options={pickupLocations.map(({ id, name }) => ({
                        id,
                        name: t('Khách đến nhận tại {name}', { name }),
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
                      label={t('Địa chỉ đã lưu')}
                      options={[
                        { value: '-1', label: t('Địa chỉ khác'), disabled: true },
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

            <FormSection title={t('Địa chỉ thanh toán')}>
              <FormCheckboxField
                label={collected ? t('Không có địa chỉ thanh toán') : t('Giống địa chỉ giao hàng')}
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
            <FormSection title={t('Vận chuyển và thanh toán')}>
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
              <Controller
                control={control}
                name="paymentMethod"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label={t('Khách thanh toán bằng')}
                    options={gateways}
                    labels={gatewayLabels}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
              <TextField
                label={t('Mã giảm giá')}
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
              <TextareaField
                label={t('Ghi chú')}
                rows={2}
                error={errors.note?.message}
                {...register('note')}
              />
            </FormSection>

            <FormSection title={t('Tổng cộng')}>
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
                  <BusyLabel busy={saving}>{t('Đặt hàng')}</BusyLabel>
                </Button>
              )}
              {canEdit && started && missing.length > 0 && (
                <p id="missing" role="status" className="text-sm">
                  {t('Để đặt hàng, còn cần {parts}.', { parts: formatList(missing) })}
                </p>
              )}
              {stored && !saving && (
                <p role="status" className="text-xs text-muted-foreground">
                  {t('Đã lưu. Bạn có thể làm tiếp sau trong mục')}{' '}
                  <Link to="/drafts" className="text-link hover:underline">
                    {t('Đơn nháp và giỏ hàng')}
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
          ? t('Không có sản phẩm nào cần giao.')
          : t('Thêm sản phẩm để xem phương thức vận chuyển.')}
      </p>
    )
  }
  if (quote.shippingOptions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {addressed
          ? t(
              'Không có phương thức nào giao đến địa chỉ này. Kiểm tra địa chỉ hoặc cài đặt vận chuyển.',
            )
          : t('Nhập địa chỉ giao hàng để xem phương thức vận chuyển.')}
      </p>
    )
  }
  return (
    <Field>
      <FieldLabel>{t('Phương thức vận chuyển')}</FieldLabel>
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
            <span className="tabular-nums">{price === 0 ? t('Miễn phí') : formatMoney(price)}</span>
          </label>
        ))}
      </RadioGroup>
    </Field>
  )
}

function Totals({ quote, className }: { quote: Quote; className?: string }) {
  const rows = [
    [t('Tạm tính'), quote.subtotal],
    ...(quote.discountTotal > 0
      ? ([[t('Khuyến mãi // on an order'), -quote.discountTotal]] as const)
      : []),
    [t('Vận chuyển'), quote.needsShipping ? null : quote.shippingTotal],
    ...(quote.taxTotal > 0 && !quote.taxIncluded ? ([[t('Thuế'), quote.taxTotal]] as const) : []),
  ] as const
  return (
    <dl className={cn('grid gap-2 text-sm transition-opacity', className)}>
      {rows.map(([label, amount]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt>{label}</dt>
          <dd className="tabular-nums">{amount === null ? t('Chưa chọn') : formatMoney(amount)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 text-base font-semibold">
        <dt>{t('Tổng cộng')}</dt>
        <dd className="tabular-nums">{formatMoney(quote.total)}</dd>
      </div>
      {quote.taxTotal > 0 && quote.taxIncluded && (
        <div className="flex justify-between gap-4">
          <dt>{t('Trong đó thuế {tax}', { tax: taxName() })}</dt>
          <dd className="tabular-nums">{formatMoney(quote.taxTotal)}</dd>
        </div>
      )}
    </dl>
  )
}
