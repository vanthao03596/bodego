import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useWatch } from 'react-hook-form'

import { CheckboxField, TextareaField, TextField } from '../../components/form-fields'
import { FormRecordPicker } from '../../components/record-picker'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { gatewaysQuery, useGateway } from '../../features/orders/api'
import {
  hasVietQR,
  paymentFormSchema,
  paymentSettingsQuery,
  savePaymentSettings,
  toPaymentForm,
} from '../../features/payments/api'
import { bankOptions } from '../../features/payments/banks'
import { connectionQuery, watchersQuery } from '../../features/payments/connection'
import { useCan } from '../../lib/auth/auth'
import { allows } from '../../lib/auth/session'
import { withSeen } from '../../lib/crud/seen'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { m } from '../../lib/text'
import { BankConnectionSection } from './-components/bank-connection'

export const Route = createFileRoute('/_app/payments')({
  loader: async ({ context: { queryClient, auth } }) => {
    await Promise.all([
      loadQuery(queryClient, paymentSettingsQuery),
      loadQuery(queryClient, gatewaysQuery),
      allows(auth.getUser(), 'payments.edit') &&
        Promise.all([
          loadQuery(queryClient, connectionQuery),
          loadQuery(queryClient, watchersQuery),
        ]),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.payments()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: PaymentsPage,
})

function onlineHint(gateway: ReturnType<typeof useGateway>) {
  if (!gateway) return m.payments_no_payment_gateway_connected_yet()
  if (gateway.test) return m.payments_connected_to_test_gateway()
  return m.payments_customers_pay_by_card({ gateway: gateway.name })
}

function PaymentsPage() {
  const { data: settings } = useSuspenseQuery(paymentSettingsQuery)
  const gateway = useGateway()
  const canEdit = useCan('payments.edit')
  const { data: connection } = useQuery({ ...connectionQuery, enabled: canEdit })
  const { data: watchers } = useQuery({ ...watchersQuery, enabled: canEdit })
  const save = useMutation(savePaymentSettings)
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: paymentFormSchema,
    values: toPaymentForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (_values, changes, reset, opened) =>
      save.mutate(withSeen(changes, opened), {
        onSuccess: (saved) => {
          reset(toPaymentForm(saved))
          toast.success(m.payments_saved_payment_settings())
        },
      }),
  })
  const [cod, bankTransfer, online] = useWatch({
    control,
    name: ['cod', 'bankTransfer', 'online'],
  })
  const chosen = [cod, bankTransfer, online].filter(Boolean).length
  const vietQR = hasVietQR()

  /** The last one stays: without any, customers couldn't order. */
  const method = (name: 'cod' | 'bankTransfer' | 'online', checked: boolean) => ({
    checked,
    disabled: (checked && chosen === 1) || (name === 'online' && !gateway && !checked),
    onCheckedChange: (next: boolean) => setValue(name, next, { shouldDirty: true }),
  })

  return (
    <div className="max-w-short space-y-page">
      <PageHeader title={m.payments()} description={m.payments_how_customers_can_pay()} />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection
            title={m.payments_ways_to_pay()}
            description={chosen === 1 ? m.payments_at_least_one_is_needed() : undefined}
          >
            <CheckboxField
              label={m.cash_on_delivery()}
              hint={m.payments_customers_pay_courier_in_cash()}
              {...method('cod', cod)}
            />
            <CheckboxField
              label={m.bank_transfer()}
              hint={
                vietQR
                  ? connection?.automatic
                    ? m.payments_customers_scan_and_order_records()
                    : m.payments_customers_scan_qr_code()
                  : m.payments_customers_follow_your_instructions()
              }
              {...method('bankTransfer', bankTransfer)}
            />
            <CheckboxField
              label={m.online_payment()}
              hint={onlineHint(gateway)}
              {...method('online', online)}
            />
          </FormSection>
          {bankTransfer && (
            <FormSection
              title={m.payments_bank_account()}
              description={
                vietQR ? m.payments_used_to_make_vietqr_code() : m.payments_customers_read()
              }
            >
              {vietQR && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormRecordPicker
                    label={m.payments_bank()}
                    emptyLabel={m.payments_search_banks()}
                    className="sm:col-span-2"
                    options={bankOptions}
                    control={control}
                    name="bankBin"
                    error={errors.bankBin?.message}
                  />
                  <TextField
                    label={m.payments_account_number()}
                    autoComplete="off"
                    error={errors.bankAccount?.message}
                    {...register('bankAccount')}
                  />
                  <TextField
                    label={m.account_holder()}
                    autoComplete="off"
                    error={errors.bankHolder?.message}
                    {...register('bankHolder')}
                  />
                </div>
              )}
              <TextareaField
                label={vietQR ? m.payments_note_for_customers() : m.transfer_instructions()}
                hint={
                  vietQR
                    ? m.payments_optional_shown_right_below_account()
                    : m.payments_write_it_in_your_customers()
                }
                error={errors.transferGuide?.message}
                {...register('transferGuide')}
              />
            </FormSection>
          )}
          {vietQR && connection && watchers && (bankTransfer || connection.connected) && (
            <BankConnectionSection
              connection={connection}
              watchers={watchers}
              qrAccount={settings.bankAccount}
            />
          )}
        </fieldset>
        <FormFooter
          needs="payments.edit"
          dirty={isDirty}
          saving={save.isPending}
          error={save.error}
          submitLabel={m.save_changes()}
          onDiscard={discard}
        />
      </form>
    </div>
  )
}
