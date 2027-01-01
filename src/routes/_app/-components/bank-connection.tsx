import { useMutation } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '../../../components/button'
import { ConfirmDialog } from '../../../components/confirm-dialog'
import { FormDialog, closeWith } from '../../../components/form-dialog'
import { SelectField, TextField } from '../../../components/form-fields'
import { ButtonAnchor } from '../../../components/links'
import { FormRecordPicker } from '../../../components/record-picker'
import { FormSection } from '../../../components/record'
import { Row } from '../../../components/rows'
import { toast } from '../../../components/toaster'
import { Badge, BusyLabel } from '../../../components/ui'
import { bankName, bankNumber, bankOptions } from '../../../features/payments/banks'
import {
  checkConnection,
  connectBank,
  disconnectBank,
  findAccounts,
  switchAutomatic,
} from '../../../features/payments/connection'
import type { BankAccounts, BankConnection, Watcher } from '../../../features/payments/connection'
import { formatDateTime } from '../../../lib/format'
import { m } from '../../../lib/text'
import { useZodForm } from '../../../lib/use-zod-form'
import { errorMessage } from '../../../lib/utils'

const problems: Record<
  Exclude<BankConnection['problem'], ''>,
  (values: { watcher: string }) => string
> = {
  key: m.payments_key_doesnt_work_anymore,
  plan: m.payments_plan_ended,
  account: m.payments_watcher_lost_account,
  inactive: m.payments_account_is_off_at_watcher,
  failed: m.payments_watcher_didnt_answer,
}

interface BankConnectionSectionProps extends DetailsProps {
  watchers: ReadonlyArray<Watcher>
}

/**
 * Connects a company that watches the bank account, so that transfers pay for their order by
 * themselves. What it changes is saved right away, unlike the form around it.
 */
export function BankConnectionSection({
  connection,
  watchers,
  qrAccount,
}: BankConnectionSectionProps) {
  const [connecting, setConnecting] = useState<Watcher | null>(null)
  /** The name of the watcher, which the connection loses before the dialog is gone. */
  const [disconnecting, setDisconnecting] = useState('')
  const check = useMutation(checkConnection)
  const turn = useMutation(switchAutomatic)
  const disconnect = useMutation(disconnectBank)
  const failed = { onError: (error: Error) => toast.error(errorMessage(error)) }
  const { available, connected, automatic, problem, name: watcher } = connection
  const current = watchers.find(({ id }) => id === connection.watcher)

  return (
    <FormSection
      title={m.payments_confirm_transfers_by_themselves()}
      description={m.payments_what_confirming_does()}
      actions={connected && <Status connection={connection} />}
    >
      {connected && (
        <>
          <Details connection={connection} qrAccount={qrAccount} />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={check.isPending}
              onClick={() =>
                check.mutate(undefined, {
                  ...failed,
                  onSuccess: (now) => {
                    if (now.problem === '') toast.success(m.payments_connection_works({ watcher }))
                    else toast.error(problems[now.problem]({ watcher }))
                  },
                })
              }
            >
              <BusyLabel busy={check.isPending}>{m.payments_check_connection()}</BusyLabel>
            </Button>
            <Button
              disabled={turn.isPending}
              onClick={() =>
                turn.mutate(!automatic, {
                  ...failed,
                  onSuccess: (now) =>
                    toast.success(
                      now.automatic ? m.payments_turned_it_on() : m.payments_turned_it_off(),
                    ),
                })
              }
            >
              {automatic ? m.payments_turn_it_off() : m.payments_turn_it_on()}
            </Button>
            {current && (
              <Button onClick={() => setConnecting(current)}>
                {m.payments_change_account_or_key()}
              </Button>
            )}
            <Button className="text-danger" onClick={() => setDisconnecting(watcher)}>
              {m.payments_disconnect()}
            </Button>
          </div>
        </>
      )}
      {!connected && !available && (
        <p className="text-sm text-muted-foreground">{m.payments_server_cant_keep_keys()}</p>
      )}
      {!connected &&
        available &&
        watchers.map((one) => (
          <Fragment key={one.id}>
            <p className="text-sm text-muted-foreground">{one.whatItNeeds}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setConnecting(one)}>
                {m.payments_connect_watcher({ watcher: one.name })}
              </Button>
              <ButtonAnchor variant="ghost" href={one.website} target="_blank" rel="noreferrer">
                {m.payments_open_watcher({ watcher: one.name })}
              </ButtonAnchor>
            </div>
          </Fragment>
        ))}
      {connecting && (
        <ConnectDialog
          watcher={connecting}
          connected={connected && problem !== 'key'}
          onClose={() => setConnecting(null)}
        />
      )}
      {disconnecting && (
        <ConfirmDialog
          title={m.payments_disconnect_question({ watcher: disconnecting })}
          description={m.payments_shop_forgets_keys({ watcher: disconnecting })}
          confirmLabel={m.payments_disconnect()}
          pending={disconnect.isPending}
          error={disconnect.error ? errorMessage(disconnect.error) : undefined}
          onConfirm={() =>
            disconnect.mutate(
              undefined,
              closeWith(
                () => setDisconnecting(''),
                m.payments_disconnected({ watcher: disconnecting }),
              ),
            )
          }
          onCancel={() => {
            setDisconnecting('')
            disconnect.reset()
          }}
        />
      )}
    </FormSection>
  )
}

function Status({ connection: { automatic, test, problem } }: { connection: BankConnection }) {
  return (
    <span className="flex gap-2">
      {test && <Badge tone="amber">{m.payments_test()}</Badge>}
      {!automatic ? (
        <Badge>{m.payments_off()}</Badge>
      ) : problem === '' ? (
        <Badge tone="green">{m.payments_on()}</Badge>
      ) : (
        <Badge tone="red">{m.payments_problem()}</Badge>
      )}
    </span>
  )
}

interface DetailsProps {
  connection: BankConnection
  /** The account in the QR codes that customers get. */
  qrAccount: string
}

function Details({ connection, qrAccount }: DetailsProps) {
  const { problem, test, bank, account, holder, key, checkedAt, reports, reportTo } = connection
  const watcher = connection.name
  return (
    <>
      {problem !== '' && (
        <p role="alert" className="text-sm text-danger">
          {problems[problem]({ watcher })}
        </p>
      )}
      {test && (
        <p className="text-sm text-warning">{m.payments_test_key_records_too({ watcher })}</p>
      )}
      {!test && qrAccount !== account && (
        <p role="alert" className="text-sm text-danger">
          {m.payments_qr_code_has_another_account({ account, watcher })}
        </p>
      )}
      <dl className="grid gap-2 text-sm">
        <Row label={m.payments_reports_money_to()} value={`${bank} ${account}`} />
        <Row label={m.account_holder()} value={holder} />
        <Row label={m.payments_watcher_key({ watcher })} value={key} />
        {checkedAt && (
          <Row label={m.payments_last_check_that_worked()} value={formatDateTime(checkedAt)} />
        )}
        <Row
          label={m.payments_how_money_is_reported()}
          value={
            reports
              ? m.payments_watcher_reports_right_away({ watcher })
              : m.payments_shop_asks_every_minute({ watcher })
          }
        />
      </dl>
      <TextField
        label={m.payments_address_for_reports()}
        hint={
          reports
            ? m.payments_shop_gave_it_to_watcher({ watcher })
            : m.payments_watcher_cant_reach_it({ watcher })
        }
        readOnly
        value={reportTo}
        onFocus={(event) => event.target.select()}
      />
    </>
  )
}

const connectSchema = z.object({
  accessKey: z.string().trim().max(200),
  secretKey: z.string().trim().max(200),
  bankId: z.string(),
  bankBin: z.string(),
})

interface ConnectDialogProps {
  watcher: Watcher
  /** The shop has working keys of this watcher. */
  connected: boolean
  onClose: () => void
}

/** Asks for the keys, then for one of the bank accounts that they open. */
function ConnectDialog({ watcher, connected, onClose }: ConnectDialogProps) {
  const find = useMutation(findAccounts)
  const connect = useMutation(connectBank)
  const [accounts, setAccounts] = useState<BankAccounts | null>(null)
  const {
    register,
    control,
    submit,
    setValue,
    formState: { errors },
  } = useZodForm({
    schema: connectSchema,
    values: { accessKey: '', secretKey: '', bankId: '', bankBin: '' },
    serverError: accounts ? connect.error : find.error,
    onSubmit: ({ accessKey, secretKey, bankId, bankBin }) => {
      const keys = { watcher: watcher.id, accessKey, secretKey }
      if (accounts) {
        connect.mutate(
          { ...keys, bankId, bankBin, bankName: bankName(bankBin) },
          closeWith(onClose, m.payments_connected({ watcher: watcher.name })),
        )
        return
      }
      find.mutate(keys, {
        onSuccess: (found) => {
          setAccounts(found)
          choose(found.items.find(({ active }) => active))
        },
      })
    },
  })
  const bankId = useWatch({ control, name: 'bankId' })
  const choose = (account?: BankAccounts['items'][number]) => {
    setValue('bankId', account?.id ?? '')
    setValue('bankBin', bankNumber(account?.bank ?? ''))
  }

  return (
    <FormDialog
      title={m.payments_connect_watcher({ watcher: watcher.name })}
      submitLabel={accounts ? m.payments_connect() : m.continue()}
      needsPerson
      wide
      pending={find.isPending || connect.isPending}
      error={accounts ? connect.error : find.error}
      disabled={accounts !== null && bankId === ''}
      onSubmit={submit}
      onClose={onClose}
    >
      {accounts === null ? (
        <>
          <p className="text-sm text-muted-foreground">
            {watcher.whereToFindKeys}
            {connected && ` ${m.payments_leave_both_empty()}`}
          </p>
          <TextField
            label="Access Key"
            autoComplete="off"
            spellCheck={false}
            error={errors.accessKey?.message}
            {...register('accessKey')}
          />
          <TextField
            label="Secret Key"
            type="password"
            // `off` doesn't keep browsers from filling in the person's own password.
            autoComplete="new-password"
            hint={m.payments_keys_are_encrypted()}
            error={errors.secretKey?.message}
            {...register('secretKey')}
          />
        </>
      ) : (
        <>
          <SelectField
            label={m.payments_reports_money_to()}
            options={accounts.items.map(({ id, bank, account, holder, active }) => ({
              value: id,
              label: [bank, account, holder, active ? '' : `(${m.payments_off()})`]
                .join(' ')
                .trim(),
              disabled: !active,
            }))}
            value={bankId}
            onValueChange={(next) => choose(accounts.items.find(({ id }) => id === next))}
            error={errors.bankId?.message}
          />
          {!accounts.items.some(({ active }) => active) && (
            <p role="alert" className="text-sm text-danger">
              {m.payments_no_account_at_watcher({ watcher: watcher.name })}
            </p>
          )}
          {accounts.test ? (
            <p className="text-sm text-muted-foreground">{m.payments_test_key_changes_no_code()}</p>
          ) : (
            <>
              <FormRecordPicker
                label={m.payments_bank_in_qr_code()}
                emptyLabel={m.payments_search_banks()}
                options={bankOptions}
                control={control}
                name="bankBin"
                error={errors.bankBin?.message}
              />
              <p className="text-sm text-muted-foreground">
                {m.payments_customers_pay_this_account_from_now()}
              </p>
            </>
          )}
        </>
      )}
    </FormDialog>
  )
}
