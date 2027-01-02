import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { SyntheticEvent } from 'react'
import { useWatch } from 'react-hook-form'
import { z } from 'zod'

import { FormChoiceField, SelectField, TextField } from '../../../../components/form-fields'
import { FormNumberField } from '../../../../components/number-input'
import { FormRecordPicker } from '../../../../components/record-picker'
import { Row } from '../../../../components/rows'
import { toast } from '../../../../components/toaster'
import {
  deliveryOptionsQuery,
  quoteQuery,
  useCompanies,
  waybillActions,
} from '../../../../features/carriers/api'
import type { DeliveryOptions, Offer, ParcelContents } from '../../../../features/carriers/api'
import {
  MAX_COD,
  MAX_SIZE,
  MAX_WEIGHT,
  codOfParcel,
  inspectionLabels,
  inspections,
  transportLabels,
  transports,
} from '../../../../features/carriers/model'
import { rememberCarrier } from '../../../../features/orders/carrier'
import type { Order } from '../../../../features/orders/model'
import { formatDate } from '../../../../lib/format'
import { formatMoney, moneyText, requiredMoney, wholeField, wholeText } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import { useDebounced } from '../../../../lib/use-debounced'
import { useOnceKey } from '../../../../lib/use-once-key'
import { useZodForm } from '../../../../lib/use-zod-form'
import { errorMessage } from '../../../../lib/utils'

interface Tracking {
  carrier: string
  trackingNumber: string
}

interface CarrierOptions {
  order: Order
  /** What the customer still has to pay for the parcel. */
  due: number
  /** Where the parcel leaves from. Null when no connected carrier can take it. */
  locationId: number | null
  contents: ParcelContents
  /** What's in it, for its weight. */
  lines: ReadonlyArray<{ lineId: number | undefined; quantity: number }>
  initial: Tracking
  onClose: () => void
  /** Someone else takes it, whose number staff know. */
  onTracking: (tracking: Tracking) => void
}

/** Who delivers a parcel: a connected carrier, which gets a waybill, or anyone else, with the number they gave. */
export function useCarrier({
  order,
  due,
  locationId,
  contents,
  lines,
  initial,
  onClose,
  onTracking,
}: CarrierOptions) {
  const { data: options } = useQuery({
    ...deliveryOptionsQuery(order.id),
    enabled: locationId !== null,
  })
  const companyOf = useCompanies()
  const offers =
    locationId === null
      ? []
      : (options?.offers.filter(({ locations }) => locations.includes(locationId)) ?? [])
  // Whoever took the last parcel usually takes the next one.
  const usual =
    initial.trackingNumber === ''
      ? offers.find((one) => ['', companyOf(one.carrier).name].includes(initial.carrier))
      : undefined
  const [picked, setPicked] = useState<string | null>(null)
  const chosen = picked ?? usual?.carrier ?? 'other'
  const offer = offers.find((one) => one.carrier === chosen)
  const [carrier, setCarrier] = useState(initial.carrier)
  const [trackingNumber, setTrackingNumber] = useState(initial.trackingNumber)
  const waybill = useWaybill({
    order,
    due,
    offer,
    weights: options?.weights ?? [],
    contents,
    lines,
    onClose,
  })

  return {
    /** The name of the carrier that gets a waybill. Undefined when staff enter a number. */
    booking: offer && companyOf(offer.carrier).name,
    pending: waybill.pending,
    error: waybill.error,
    /** Nothing that can be typed here would let the carrier take it. */
    blocked: waybill.unknownPlace,
    submit: (event: SyntheticEvent) => {
      if (offer) waybill.submit(event)
      else onTracking({ carrier: carrier.trim(), trackingNumber: trackingNumber.trim() })
    },
    fields: (
      <>
        {offers.length > 0 && (
          <SelectField
            label={m.carrier_deliver_with()}
            options={[
              ...offers.map((one) => ({
                value: one.carrier,
                label: companyOf(one.carrier).fullName,
              })),
              { value: 'other', label: m.carrier_another_carrier() },
            ]}
            value={chosen}
            onValueChange={(next) => {
              setPicked(next)
              waybill.reset()
              // Those of the list aren't "another carrier".
              const listed = offers.some((one) => companyOf(one.carrier).name === carrier)
              if (listed && trackingNumber === '') setCarrier('')
            }}
          />
        )}
        {offer ? (
          waybill.fields
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={m.orders_carrier()}
              maxLength={100}
              value={carrier}
              onChange={(event) => setCarrier(event.target.value)}
            />
            <TextField
              label={m.orders_tracking_number()}
              autoComplete="off"
              maxLength={100}
              value={trackingNumber}
              onChange={(event) => setTrackingNumber(event.target.value)}
            />
          </div>
        )}
      </>
    ),
  }
}

/** An amount in đồng up to what the carrier takes. */
const upTo = (max: number) =>
  requiredMoney.refine((amount) => Number.isNaN(amount) || amount <= max, {
    message: m.carrier_enter_up_to({ amount: formatMoney(max) }),
  })

const parcelSchema = z.object({
  weight: wholeField(1, MAX_WEIGHT),
  length: wholeField(1, MAX_SIZE),
  width: wholeField(1, MAX_SIZE),
  height: wholeField(1, MAX_SIZE),
  cod: upTo(MAX_COD),
  inspection: z.enum(inspections),
  transport: z.enum(transports),
  note: z.string().trim().max(500),
})

function useWaybill({
  order,
  due,
  offer,
  weights,
  contents,
  lines,
  onClose,
}: Pick<CarrierOptions, 'order' | 'due' | 'contents' | 'lines' | 'onClose'> & {
  /** Of the carrier that should take it. */
  offer: Offer | undefined
  weights: DeliveryOptions['weights']
}) {
  const key = useOnceKey()
  const owed = Math.max(0, -order.balance)
  const book = useMutation(waybillActions.book(order.id))
  const company = useCompanies()(offer?.carrier ?? '')
  const { name: carrier } = company
  const sum = (of: (lineId: number) => number | undefined) =>
    lines.reduce((total, { lineId, quantity }) => total + (of(lineId ?? 0) ?? 0) * quantity, 0)
  const weight = sum((id) => weights.find(({ lineId }) => lineId === id)?.weight)
  const worth = sum((id) => order.lines.find((line) => line.id === id)?.unitPrice)
  const { min, max } = company.insurance
  // Without `byName` the API needs to hear which ward it is.
  const choosing = offer !== undefined && !offer.byName
  const schema = parcelSchema.extend({
    insurance: upTo(max).refine((amount) => Number.isNaN(amount) || amount >= min, {
      message: m.enter_amount(),
    }),
    wardId: choosing ? z.string().min(1, m.carrier_choose_ward()) : z.string(),
  })
  const inspection = company.inspections.find((one) => one === offer?.defaults.inspection)

  const {
    register,
    control,
    submit,
    resetField,
    formState: { errors },
  } = useZodForm({
    schema,
    // Fields that nobody has touched follow what's picked.
    values: {
      // '' when the carrier finds the ward by its name, and until staff choose one.
      wardId: choosing ? wholeText(offer.ward?.id) : '',
      weight: weight > 0 ? wholeText(weight) : '',
      length: wholeText(offer?.defaults.length),
      width: wholeText(offer?.defaults.width),
      height: wholeText(offer?.defaults.height),
      cod: moneyText(codOfParcel(order, due)),
      // Those that have to hear a value get the right one.
      insurance: moneyText(min > 0 ? Math.min(max, Math.max(min, worth)) : 0),
      inspection: inspection ?? company.inspections[0],
      transport: transports[0],
      note: '',
    },
    onSubmit: (parcel) =>
      offer &&
      book.mutate(
        {
          key,
          carrier: offer.carrier,
          ...contents,
          parcel: { ...parcel, wardId: Number(parcel.wardId) },
        },
        {
          onSuccess: (saved) => {
            rememberCarrier(carrier)
            onClose()
            const made = saved.fulfillments.findLast(({ waybill }) => waybill !== null)?.waybill
            toast.success(m.carrier_made_waybill({ code: made?.code ?? '' }))
          },
        },
      ),
  })

  const parsed = schema.safeParse(useWatch({ control }))
  const empty = 'items' in contents && contents.items.length === 0
  const body =
    offer && parsed.success && !empty
      ? {
          carrier: offer.carrier,
          ...contents,
          parcel: { ...parsed.data, wardId: Number(parsed.data.wardId) },
        }
      : null
  const text = body && JSON.stringify(body)
  const settled = useDebounced(text)
  const quote = useQuery({
    ...quoteQuery(order.id, settled === null ? null : (JSON.parse(settled) as typeof body)),
    // Once it's booked, there's nothing left to ask about.
    enabled: !book.isPending && !book.isSuccess,
    placeholderData: keepPreviousData,
  })
  // The last answer stays while the next one is on its way, but not under another carrier's name.
  const answer = quote.data?.carrier === offer?.carrier ? quote.data : undefined
  const unknownPlace = choosing && offer.wards.length === 0
  const { ward = '', city = '' } = order.shippingAddress ?? {}

  return {
    pending: book.isPending,
    error: book.error,
    unknownPlace,
    /** Forgets what only makes sense for the carrier that was picked before. */
    reset: () => {
      book.reset()
      resetField('wardId')
      resetField('inspection')
    },
    submit,
    fields: unknownPlace ? (
      <p role="alert" className="text-sm text-danger">
        {m.carrier_doesnt_know_province({ carrier, city })}
      </p>
    ) : (
      <>
        {offer?.test && (
          <p className="text-sm text-warning">{m.carrier_nobody_picks_up({ carrier })}</p>
        )}
        {choosing && (
          <FormRecordPicker
            label={m.carrier_ward({ carrier })}
            hint={
              ward === ''
                ? m.carrier_order_has_no_ward()
                : m.carrier_has_no_such_ward({ carrier, place: `${ward}, ${city}` })
            }
            emptyLabel={m.carrier_search_wards()}
            options={offer.wards}
            control={control}
            name="wardId"
            error={errors.wardId?.message}
          />
        )}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <FormNumberField label={m.weight_g()} control={control} name="weight" />
          {company.asksForSize && (
            <>
              <FormNumberField label={m.carrier_length()} control={control} name="length" />
              <FormNumberField label={m.carrier_width()} control={control} name="width" />
              <FormNumberField label={m.carrier_height()} control={control} name="height" />
            </>
          )}
          {company.asksForTransport && (
            <FormChoiceField
              label={m.carrier_transport()}
              options={transports}
              labels={transportLabels}
              control={control}
              name="transport"
            />
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormNumberField
            kind="money"
            label={m.carrier_cod()}
            hint={
              due < owed
                ? m.carrier_parcel_of_order({
                    amount: formatMoney(due),
                    total: formatMoney(owed),
                  })
                : m.carrier_customer_owes({ amount: formatMoney(owed) })
            }
            control={control}
            name="cod"
          />
          <FormNumberField
            kind="money"
            label={m.carrier_declared_value()}
            hint={m.carrier_what_declared_value_does({ carrier })}
            control={control}
            name="insurance"
          />
          <FormChoiceField
            label={m.carrier_before_paying()}
            options={company.inspections}
            labels={inspectionLabels}
            control={control}
            name="inspection"
          />
          <TextField label={m.carrier_note()} error={errors.note?.message} {...register('note')} />
        </div>
        <section className="rounded-md bg-muted p-3 text-sm">
          {quote.error && text === settled && !quote.isFetching ? (
            <p role="alert" className="text-danger">
              {errorMessage(quote.error)}
            </p>
          ) : text === null ? (
            <p className="text-muted-foreground">{m.carrier_fill_in_for_fee({ carrier })}</p>
          ) : answer ? (
            <dl
              aria-busy={text !== settled || quote.isFetching || quote.isPlaceholderData}
              className="grid gap-2"
            >
              <Row label={m.carrier_fee({ carrier })} value={formatMoney(answer.fee)} />
              {answer.expectedAt && (
                <Row label={m.carrier_should_arrive()} value={formatDate(answer.expectedAt)} />
              )}
            </dl>
          ) : (
            <p className="text-muted-foreground">{m.carrier_asking_for_fee({ carrier })}</p>
          )}
        </section>
      </>
    ),
  }
}
