import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '../../../components/button'
import { ConfirmDialog } from '../../../components/confirm-dialog'
import { FormDialog, closeWith } from '../../../components/form-dialog'
import { FormChoiceField, FormSelectField, TextField } from '../../../components/form-fields'
import { ButtonAnchor } from '../../../components/links'
import { FormNumberField } from '../../../components/number-input'
import { FormSection } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge, BusyLabel } from '../../../components/ui'
import { connectionActions, useCompanies } from '../../../features/carriers/api'
import type { Connection, Places } from '../../../features/carriers/api'
import { MAX_SIZE, inspectionLabels, inspections } from '../../../features/carriers/model'
import { formatDateTime } from '../../../lib/format'
import { wholeField, wholeText } from '../../../lib/money'
import { m } from '../../../lib/text'
import { useZodForm } from '../../../lib/use-zod-form'
import { errorMessage } from '../../../lib/utils'

const describeProblem = (problem: Exclude<Connection['problem'], ''>, carrier: string) =>
  problem === 'token'
    ? m.carrier_token_stopped_working({ carrier })
    : m.carrier_last_check_failed({ carrier })

interface CarrierConnectionProps {
  connection: Connection
  /** Those of the shop, from which the carrier could pick parcels up. */
  locations: ReadonlyArray<{ id: number; name: string }>
}

/** Connects the shop's account at a carrier, so that orders can get a waybill. */
export function CarrierConnection({ connection, locations }: CarrierConnectionProps) {
  const [open, setOpen] = useState<'connect' | 'disconnect' | null>(null)
  const actions = connectionActions(connection.carrier)
  const check = useMutation(actions.check)
  const disconnect = useMutation(actions.disconnect)
  const { available, connected } = connection
  const { name: carrier, fullName, whatItNeeds, accountPage } = useCompanies()(connection.carrier)
  const checkNow = () =>
    check.mutate(undefined, {
      onSuccess: ({ problem }) => {
        if (problem === '') toast.success(m.carrier_connection_works({ carrier }))
        else toast.error(describeProblem(problem, carrier))
      },
      onError: (error) => toast.error(errorMessage(error)),
    })

  return (
    <FormSection
      title={fullName}
      description={m.carrier_what_it_does({ carrier })}
      actions={connected && <Status connection={connection} />}
    >
      {connected && (
        <>
          <Details connection={connection} locations={locations} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={check.isPending} onClick={checkNow}>
              <BusyLabel busy={check.isPending}>{m.carrier_check_connection()}</BusyLabel>
            </Button>
            <Button onClick={() => setOpen('connect')}>{m.carrier_change()}</Button>
            <Button className="text-danger" onClick={() => setOpen('disconnect')}>
              {m.carrier_disconnect()}
            </Button>
          </div>
        </>
      )}
      {!connected && !available && (
        <p className="text-sm text-muted-foreground">{m.carrier_server_cant_keep_token()}</p>
      )}
      {!connected && available && (
        <>
          <p className="text-sm text-muted-foreground">{whatItNeeds}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setOpen('connect')}>{m.carrier_connect({ carrier })}</Button>
            <ButtonAnchor variant="ghost" href={accountPage} target="_blank" rel="noreferrer">
              {m.carrier_open_developers()}
            </ButtonAnchor>
          </div>
        </>
      )}
      {open === 'connect' && (
        <ConnectDialog
          connection={connection}
          locations={locations}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'disconnect' && (
        <ConfirmDialog
          title={m.carrier_disconnect_question({ carrier })}
          description={m.carrier_what_disconnecting_does({ carrier })}
          confirmLabel={m.carrier_disconnect()}
          pending={disconnect.isPending}
          error={disconnect.error ? errorMessage(disconnect.error) : undefined}
          onConfirm={() =>
            disconnect.mutate(
              undefined,
              closeWith(() => setOpen(null), m.carrier_disconnected({ carrier })),
            )
          }
          onCancel={() => {
            setOpen(null)
            disconnect.reset()
          }}
        />
      )}
    </FormSection>
  )
}

function Status({ connection: { test, problem } }: { connection: Connection }) {
  return (
    <span className="flex gap-2">
      {test && <Badge tone="amber">{m.carrier_test()}</Badge>}
      {problem === '' ? (
        <Badge tone="green">{m.carrier_connected_badge()}</Badge>
      ) : (
        <Badge tone="red">{m.carrier_problem()}</Badge>
      )}
    </span>
  )
}

function Details({ connection, locations }: CarrierConnectionProps) {
  const { problem, test, token, shopCode, checkedAt, pickups, reportTo } = connection
  const { name: carrier } = useCompanies()(connection.carrier)
  const rows = [
    ...locations.map(({ id, name }) => {
      const pickup = pickups.find(({ locationId }) => locationId === id)
      return {
        key: id,
        label: m.carrier_picks_up_for({ carrier, location: name }),
        value: pickup ? `${pickup.name}, ${pickup.address}` : m.carrier_not_from_here({ carrier }),
      }
    }),
    { key: 'token', label: m.carrier_token(), value: token },
    ...(shopCode ? [{ key: 'shop', label: m.carrier_shop_code(), value: shopCode }] : []),
    ...(checkedAt
      ? [{ key: 'checked', label: m.carrier_last_check(), value: formatDateTime(checkedAt) }]
      : []),
  ]
  return (
    <>
      {problem !== '' && (
        <p role="alert" className="text-sm text-danger">
          {describeProblem(problem, carrier)}
        </p>
      )}
      {test && <p className="text-sm text-warning">{m.carrier_nobody_picks_up({ carrier })}</p>}
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
        {rows.map(({ key, label, value }) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {reportTo !== '' && (
        <TextField
          label={m.carrier_address_for_reports()}
          hint={m.carrier_where_to_put_address({ carrier })}
          readOnly
          value={reportTo}
          onFocus={(event) => event.target.select()}
        />
      )}
    </>
  )
}

const size = wholeField(1, MAX_SIZE)
const connectSchema = z.object({
  token: z.string().trim().max(200),
  shopCode: z.string().trim().max(100),
  /** Where the carrier picks up for each location, '' for nowhere. */
  pickups: z.array(z.string()),
  inspection: z.enum(inspections),
  length: size,
  width: size,
  height: size,
})

/** Asks for the token, then for the places that it opens. */
function ConnectDialog({
  connection,
  locations,
  onClose,
}: CarrierConnectionProps & { onClose: () => void }) {
  const company = useCompanies()(connection.carrier)
  const { name: carrier } = company
  const actions = connectionActions(connection.carrier)
  const find = useMutation(actions.findPlaces)
  const connect = useMutation(actions.connect)
  const [found, setFound] = useState<Places | null>(null)
  const {
    register,
    control,
    submit,
    setValue,
    formState: { errors },
  } = useZodForm({
    schema: company.needsShopCode
      ? connectSchema.extend({
          shopCode: connectSchema.shape.shopCode.min(1, m.carrier_enter_shop_code()),
        })
      : connectSchema,
    values: {
      token: '',
      shopCode: connection.shopCode,
      pickups: locations.map(() => ''),
      inspection: connection.inspection,
      length: wholeText(connection.length),
      width: wholeText(connection.width),
      height: wholeText(connection.height),
    },
    serverError: found ? connect.error : find.error,
    onSubmit: ({ pickups, ...values }) => {
      if (found) {
        connect.mutate(
          {
            ...values,
            pickups: pickups.flatMap((placeId, index) =>
              placeId === '' ? [] : [{ locationId: locations[index].id, placeId: Number(placeId) }],
            ),
          },
          closeWith(onClose, m.carrier_connected({ carrier })),
        )
        return
      }
      const { token, shopCode } = values
      find.mutate(
        { token, shopCode },
        {
          onSuccess: (answer) => {
            setFound(answer)
            locations.forEach(({ id }, index) => {
              const before = connection.pickups.find(({ locationId }) => locationId === id)?.placeId
              const known = answer.items.some((place) => place.id === before)
              // Nothing to choose with one of each.
              const only = locations.length === 1 && answer.items.length === 1
              const place = known ? before : only ? answer.items[0].id : undefined
              setValue(`pickups.${index}`, wholeText(place))
            })
          },
        },
      )
    },
  })
  const pickups = useWatch({ control, name: 'pickups' })
  const keepsToken = connection.connected && connection.problem !== 'token'

  return (
    <FormDialog
      title={m.carrier_connect({ carrier })}
      submitLabel={found ? m.carrier_connect_now() : m.continue()}
      needsPerson
      wide
      pending={find.isPending || connect.isPending}
      error={found ? connect.error : find.error}
      disabled={found !== null && pickups.every((placeId) => placeId === '')}
      onSubmit={submit}
      onClose={onClose}
    >
      {found === null ? (
        <>
          <p className="text-sm text-muted-foreground">
            {company.whereToFindToken}
            {keepsToken && ` ${m.carrier_leave_token_empty()}`}
          </p>
          <TextField
            label={m.carrier_token()}
            type="password"
            // `off` doesn't keep browsers from filling in the person's own password.
            autoComplete="new-password"
            hint={m.carrier_token_is_encrypted()}
            error={errors.token?.message}
            {...register('token')}
          />
          {company.needsShopCode && (
            <TextField
              label={m.carrier_shop_code()}
              autoComplete="off"
              error={errors.shopCode?.message}
              {...register('shopCode')}
            />
          )}
        </>
      ) : (
        <>
          {found.test && (
            <p className="text-sm text-warning">{m.carrier_nobody_picks_up({ carrier })}</p>
          )}
          {found.items.length === 0 ? (
            <p role="alert" className="text-sm text-danger">
              {m.carrier_account_has_no_shop({ carrier })}
            </p>
          ) : (
            locations.map(({ id, name }, index) => (
              <FormSelectField
                key={id}
                label={m.carrier_picks_up_for({ carrier, location: name })}
                options={[
                  { value: '', label: m.carrier_not_from_here({ carrier }) },
                  ...found.items.map((place) => ({
                    value: String(place.id),
                    label: `${place.name}, ${place.address}`,
                  })),
                ]}
                control={control}
                name={`pickups.${index}`}
              />
            ))
          )}
          <fieldset className="grid gap-4">
            <legend className="mb-3 text-sm text-muted-foreground">
              {m.carrier_what_parcels_start_with()}
            </legend>
            {company.asksForSize && (
              <div className="grid grid-cols-3 gap-4">
                <FormNumberField label={m.carrier_length()} control={control} name="length" />
                <FormNumberField label={m.carrier_width()} control={control} name="width" />
                <FormNumberField label={m.carrier_height()} control={control} name="height" />
              </div>
            )}
            <FormChoiceField
              label={m.carrier_before_paying()}
              options={company.inspections}
              labels={inspectionLabels}
              control={control}
              name="inspection"
            />
          </fieldset>
        </>
      )}
    </FormDialog>
  )
}
