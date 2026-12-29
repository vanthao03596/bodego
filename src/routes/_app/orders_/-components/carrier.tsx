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
import { ghnOptionsQuery, quoteQuery, waybillActions } from '../../../../features/ghn/api'
import type { GhnOptions, ParcelContents } from '../../../../features/ghn/api'
import {
  MAX_COD,
  MAX_INSURANCE,
  MAX_SIZE,
  MAX_WEIGHT,
  codLeft,
  inspectionLabels,
  inspections,
} from '../../../../features/ghn/model'
import { rememberCarrier } from '../../../../features/orders/carrier'
import type { Order } from '../../../../features/orders/model'
import { formatDate } from '../../../../lib/format'
import { formatMoney, moneyText, requiredMoney, wholeField, wholeText } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import { useDebounced } from '../../../../lib/use-debounced'
import { useOnceKey } from '../../../../lib/use-once-key'
import { useZodForm } from '../../../../lib/use-zod-form'
import { errorMessage } from '../../../../lib/utils'

const GHN = 'GHN'

interface Tracking {
  carrier: string
  trackingNumber: string
}

interface CarrierOptions {
  order: Order
  /** Where the parcel leaves from. Null when GHN can't take it. */
  locationId: number | null
  contents: ParcelContents
  /** What's in it, for its weight. */
  lines: ReadonlyArray<{ lineId: number | undefined; quantity: number }>
  initial: Tracking
  onClose: () => void
  /** Another carrier takes it, whose number staff know. */
  onTracking: (tracking: Tracking) => void
}

/** Who delivers a parcel: GHN, which gets a waybill, or anyone else, with the number they gave. */
export function useCarrier({
  order,
  locationId,
  contents,
  lines,
  initial,
  onClose,
  onTracking,
}: CarrierOptions) {
  const { data: options } = useQuery({
    ...ghnOptionsQuery(order.id),
    enabled: locationId !== null,
  })
  const usable =
    locationId !== null && options?.usable === true && options.locations.includes(locationId)
  // Whoever took the last parcel usually takes the next one.
  const [chosen, setChosen] = useState<'ghn' | 'other'>(
    initial.trackingNumber === '' && ['', GHN].includes(initial.carrier) ? 'ghn' : 'other',
  )
  const withGhn = usable && chosen === 'ghn'
  const [carrier, setCarrier] = useState(initial.carrier)
  const [trackingNumber, setTrackingNumber] = useState(initial.trackingNumber)
  const waybill = useWaybill({ order, options, contents, lines, asking: withGhn, onClose })

  return {
    withGhn,
    pending: waybill.pending,
    error: waybill.error,
    /** Nothing that can be typed here would let GHN take it. */
    blocked: withGhn && waybill.unknownPlace,
    submit: (event: SyntheticEvent) => {
      if (withGhn) waybill.submit(event)
      else onTracking({ carrier: carrier.trim(), trackingNumber: trackingNumber.trim() })
    },
    fields: (
      <>
        {usable && (
          <SelectField
            label={m.ghn_deliver_with()}
            options={[
              { value: 'ghn', label: m.ghn_name() },
              { value: 'other', label: m.ghn_another_carrier() },
            ]}
            value={chosen}
            onValueChange={(next) => {
              setChosen(next)
              if (carrier === GHN && trackingNumber === '') setCarrier('')
            }}
          />
        )}
        {withGhn ? (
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

/** An amount in đồng up to what GHN takes. */
const upTo = (max: number) =>
  requiredMoney.refine((amount) => Number.isNaN(amount) || amount <= max, {
    message: m.ghn_enter_up_to({ amount: formatMoney(max) }),
  })

const parcelSchema = z.object({
  /** '' when GHN has the ward by its name, and until staff choose one. */
  wardId: z.string(),
  weight: wholeField(1, MAX_WEIGHT),
  length: wholeField(1, MAX_SIZE),
  width: wholeField(1, MAX_SIZE),
  height: wholeField(1, MAX_SIZE),
  cod: upTo(MAX_COD),
  insurance: upTo(MAX_INSURANCE),
  inspection: z.enum(inspections),
  note: z.string().trim().max(500),
})

function useWaybill({
  order,
  options,
  contents,
  lines,
  asking,
  onClose,
}: Pick<CarrierOptions, 'order' | 'contents' | 'lines' | 'onClose'> & {
  options: GhnOptions | undefined
  /** Whether to ask GHN for the price. */
  asking: boolean
}) {
  const key = useOnceKey()
  const book = useMutation(waybillActions.book(order.id))
  const weightOf = (lineId: number | undefined) =>
    options?.weights.find((one) => one.lineId === lineId)?.weight ?? 0
  const weight = lines.reduce((sum, line) => sum + weightOf(line.lineId) * line.quantity, 0)
  // Without `byName` the API needs to hear which ward it is.
  const choosing = options !== undefined && !options.byName
  const schema = choosing
    ? parcelSchema.extend({ wardId: z.string().min(1, m.ghn_choose_ward()) })
    : parcelSchema
  const inspection = inspections.find((one) => one === options?.defaults.inspection)

  const {
    register,
    control,
    submit,
    formState: { errors },
  } = useZodForm({
    schema,
    // Fields that nobody has touched follow what's picked.
    values: {
      wardId: choosing ? wholeText(options.ward?.id) : '',
      weight: weight > 0 ? wholeText(weight) : '',
      length: wholeText(options?.defaults.length),
      width: wholeText(options?.defaults.width),
      height: wholeText(options?.defaults.height),
      cod: moneyText(codLeft(order)),
      insurance: moneyText(0),
      inspection: inspection ?? inspections[0],
      note: '',
    },
    onSubmit: (parcel) =>
      book.mutate(
        { key, ...contents, parcel: { ...parcel, wardId: Number(parcel.wardId) } },
        {
          onSuccess: (saved) => {
            rememberCarrier(GHN)
            onClose()
            const made = saved.fulfillments.findLast(({ waybill }) => waybill !== null)?.waybill
            toast.success(m.ghn_made_waybill({ code: made?.code ?? '' }))
          },
        },
      ),
  })

  const parsed = schema.safeParse(useWatch({ control }))
  const empty = 'items' in contents && contents.items.length === 0
  const body =
    asking && parsed.success && !empty
      ? { ...contents, parcel: { ...parsed.data, wardId: Number(parsed.data.wardId) } }
      : null
  const text = body && JSON.stringify(body)
  const settled = useDebounced(text)
  const quote = useQuery({
    ...quoteQuery(order.id, settled === null ? null : (JSON.parse(settled) as typeof body)),
    // Once it's booked, there's nothing left to ask about.
    enabled: !book.isPending && !book.isSuccess,
    placeholderData: keepPreviousData,
  })
  const unknownPlace = choosing && options.wards.length === 0
  const { ward = '', city = '' } = order.shippingAddress ?? {}

  return {
    pending: book.isPending,
    error: book.error,
    unknownPlace,
    submit,
    fields: unknownPlace ? (
      <p role="alert" className="text-sm text-danger">
        {m.ghn_doesnt_know_province({ city })}
      </p>
    ) : (
      <>
        {options?.test && <p className="text-sm text-warning">{m.ghn_nobody_picks_up()}</p>}
        {choosing && (
          <FormRecordPicker
            label={m.ghn_ward()}
            hint={
              ward === ''
                ? m.ghn_order_has_no_ward()
                : m.ghn_has_no_such_ward({ place: `${ward}, ${city}` })
            }
            emptyLabel={m.ghn_search_wards()}
            options={options.wards}
            control={control}
            name="wardId"
            error={errors.wardId?.message}
          />
        )}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <FormNumberField label={m.weight_g()} control={control} name="weight" />
          <FormNumberField label={m.ghn_length()} control={control} name="length" />
          <FormNumberField label={m.ghn_width()} control={control} name="width" />
          <FormNumberField label={m.ghn_height()} control={control} name="height" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormNumberField
            kind="money"
            label={m.ghn_cod()}
            hint={m.ghn_customer_owes({ amount: formatMoney(Math.max(0, -order.balance)) })}
            control={control}
            name="cod"
          />
          <FormNumberField
            kind="money"
            label={m.ghn_declared_value()}
            hint={m.ghn_what_declared_value_does()}
            control={control}
            name="insurance"
          />
          <FormChoiceField
            label={m.ghn_before_paying()}
            options={inspections}
            labels={inspectionLabels}
            control={control}
            name="inspection"
          />
          <TextField label={m.ghn_note()} error={errors.note?.message} {...register('note')} />
        </div>
        <section className="rounded-md bg-muted p-3 text-sm">
          {quote.error && text === settled && !quote.isFetching ? (
            <p role="alert" className="text-danger">
              {errorMessage(quote.error)}
            </p>
          ) : text === null ? (
            <p className="text-muted-foreground">{m.ghn_fill_in_for_fee()}</p>
          ) : quote.data ? (
            <dl
              aria-busy={text !== settled || quote.isFetching || quote.isPlaceholderData}
              className="grid gap-2"
            >
              <Row label={m.ghn_fee()} value={formatMoney(quote.data.fee)} />
              {quote.data.expectedAt && (
                <Row label={m.ghn_should_arrive()} value={formatDate(quote.data.expectedAt)} />
              )}
            </dl>
          ) : (
            <p className="text-muted-foreground">{m.ghn_asking_for_fee()}</p>
          )}
        </section>
      </>
    ),
  }
}
