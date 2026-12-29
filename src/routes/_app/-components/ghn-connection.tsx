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
import { checkConnection, connectGhn, disconnectGhn, findShops } from '../../../features/ghn/api'
import type { GhnConnection, GhnShops } from '../../../features/ghn/api'
import { MAX_SIZE, inspectionLabels, inspections } from '../../../features/ghn/model'
import { formatDateTime } from '../../../lib/format'
import { wholeField, wholeText } from '../../../lib/money'
import { m } from '../../../lib/text'
import { useZodForm } from '../../../lib/use-zod-form'
import { errorMessage } from '../../../lib/utils'

/** Where people get a token. */
const DEVELOPERS = 'https://developer.ghn.vn'

const problems: Record<Exclude<GhnConnection['problem'], ''>, string> = {
  token: m.ghn_token_stopped_working(),
  failed: m.ghn_last_check_failed(),
}

interface GhnConnectionProps {
  connection: GhnConnection
  /** Those of the shop, from which GHN could pick parcels up. */
  locations: ReadonlyArray<{ id: number; name: string }>
}

/** Connects the shop's account at GHN, so that orders can get a waybill. */
export function GhnConnectionSection({ connection, locations }: GhnConnectionProps) {
  const [open, setOpen] = useState<'connect' | 'disconnect' | null>(null)
  const check = useMutation(checkConnection)
  const disconnect = useMutation(disconnectGhn)
  const { available, connected } = connection
  const checkNow = () =>
    check.mutate(undefined, {
      onSuccess: ({ problem }) => {
        if (problem === '') toast.success(m.ghn_connection_works())
        else toast.error(problems[problem])
      },
      onError: (error) => toast.error(errorMessage(error)),
    })

  return (
    <FormSection
      title={m.ghn_name()}
      description={m.ghn_what_it_does()}
      actions={connected && <Status connection={connection} />}
    >
      {connected && (
        <>
          <Details connection={connection} locations={locations} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={check.isPending} onClick={checkNow}>
              <BusyLabel busy={check.isPending}>{m.ghn_check_connection()}</BusyLabel>
            </Button>
            <Button onClick={() => setOpen('connect')}>{m.ghn_change()}</Button>
            <Button className="text-danger" onClick={() => setOpen('disconnect')}>
              {m.ghn_disconnect()}
            </Button>
          </div>
        </>
      )}
      {!connected && !available && (
        <p className="text-sm text-muted-foreground">{m.ghn_server_cant_keep_token()}</p>
      )}
      {!connected && available && (
        <>
          <p className="text-sm text-muted-foreground">{m.ghn_what_connecting_needs()}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setOpen('connect')}>{m.ghn_connect()}</Button>
            <ButtonAnchor variant="ghost" href={DEVELOPERS} target="_blank" rel="noreferrer">
              {m.ghn_open_developers()}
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
          title={m.ghn_disconnect_question()}
          description={m.ghn_what_disconnecting_does()}
          confirmLabel={m.ghn_disconnect()}
          pending={disconnect.isPending}
          error={disconnect.error ? errorMessage(disconnect.error) : undefined}
          onConfirm={() =>
            disconnect.mutate(
              undefined,
              closeWith(() => setOpen(null), m.ghn_disconnected()),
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

function Status({ connection: { test, problem } }: { connection: GhnConnection }) {
  return (
    <span className="flex gap-2">
      {test && <Badge tone="amber">{m.ghn_test()}</Badge>}
      {problem === '' ? (
        <Badge tone="green">{m.ghn_connected_badge()}</Badge>
      ) : (
        <Badge tone="red">{m.ghn_problem()}</Badge>
      )}
    </span>
  )
}

function Details({ connection, locations }: GhnConnectionProps) {
  const { problem, test, token, checkedAt, pickups, reportTo } = connection
  const rows = [
    ...locations.map(({ id, name }) => {
      const pickup = pickups.find(({ locationId }) => locationId === id)
      return {
        key: id,
        label: m.ghn_picks_up_for({ location: name }),
        value: pickup ? `${pickup.name}, ${pickup.address}` : m.ghn_not_from_here(),
      }
    }),
    { key: 'token', label: m.ghn_token(), value: token },
    ...(checkedAt
      ? [{ key: 'checked', label: m.ghn_last_check(), value: formatDateTime(checkedAt) }]
      : []),
  ]
  return (
    <>
      {problem !== '' && (
        <p role="alert" className="text-sm text-danger">
          {problems[problem]}
        </p>
      )}
      {test && <p className="text-sm text-warning">{m.ghn_nobody_picks_up()}</p>}
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
        {rows.map(({ key, label, value }) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <TextField
        label={m.ghn_address_for_reports()}
        hint={m.ghn_where_to_put_address()}
        readOnly
        value={reportTo}
        onFocus={(event) => event.target.select()}
      />
    </>
  )
}

const size = wholeField(1, MAX_SIZE)
const connectSchema = z.object({
  token: z.string().trim().max(200),
  /** Where GHN picks up for each location, '' for nowhere. */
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
}: GhnConnectionProps & { onClose: () => void }) {
  const find = useMutation(findShops)
  const connect = useMutation(connectGhn)
  const [found, setFound] = useState<GhnShops | null>(null)
  const {
    register,
    control,
    submit,
    setValue,
    formState: { errors },
  } = useZodForm({
    schema: connectSchema,
    values: {
      token: '',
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
            pickups: pickups.flatMap((shopId, index) =>
              shopId === '' ? [] : [{ locationId: locations[index].id, shopId: Number(shopId) }],
            ),
          },
          closeWith(onClose, m.ghn_connected()),
        )
        return
      }
      find.mutate(values.token, {
        onSuccess: (answer) => {
          setFound(answer)
          locations.forEach(({ id }, index) => {
            const before = connection.pickups.find(({ locationId }) => locationId === id)?.shopId
            const known = answer.items.some((shop) => shop.id === before)
            // Nothing to choose with one of each.
            const only = locations.length === 1 && answer.items.length === 1
            const shop = known ? before : only ? answer.items[0].id : undefined
            setValue(`pickups.${index}`, wholeText(shop))
          })
        },
      })
    },
  })
  const pickups = useWatch({ control, name: 'pickups' })
  const keepsToken = connection.connected && connection.problem !== 'token'

  return (
    <FormDialog
      title={m.ghn_connect()}
      submitLabel={found ? m.ghn_connect_now() : m.continue()}
      needsPerson
      wide
      pending={find.isPending || connect.isPending}
      error={found ? connect.error : find.error}
      disabled={found !== null && pickups.every((shopId) => shopId === '')}
      onSubmit={submit}
      onClose={onClose}
    >
      {found === null ? (
        <>
          <p className="text-sm text-muted-foreground">
            {m.ghn_where_to_find_token()}
            {keepsToken && ` ${m.ghn_leave_token_empty()}`}
          </p>
          <TextField
            label={m.ghn_token()}
            type="password"
            // `off` doesn't keep browsers from filling in the person's own password.
            autoComplete="new-password"
            hint={m.ghn_token_is_encrypted()}
            error={errors.token?.message}
            {...register('token')}
          />
        </>
      ) : (
        <>
          {found.test && <p className="text-sm text-warning">{m.ghn_nobody_picks_up()}</p>}
          {found.items.length === 0 ? (
            <p role="alert" className="text-sm text-danger">
              {m.ghn_account_has_no_shop()}
            </p>
          ) : (
            locations.map(({ id, name }, index) => (
              <FormSelectField
                key={id}
                label={m.ghn_picks_up_for({ location: name })}
                options={[
                  { value: '', label: m.ghn_not_from_here() },
                  ...found.items.map((shop) => ({
                    value: String(shop.id),
                    label: `${shop.name}, ${shop.address}`,
                  })),
                ]}
                control={control}
                name={`pickups.${index}`}
              />
            ))
          )}
          <fieldset className="grid gap-4">
            <legend className="mb-3 text-sm text-muted-foreground">
              {m.ghn_what_parcels_start_with()}
            </legend>
            <div className="grid grid-cols-3 gap-4">
              <FormNumberField label={m.ghn_length()} control={control} name="length" />
              <FormNumberField label={m.ghn_width()} control={control} name="width" />
              <FormNumberField label={m.ghn_height()} control={control} name="height" />
            </div>
            <FormChoiceField
              label={m.ghn_before_paying()}
              options={inspections}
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
