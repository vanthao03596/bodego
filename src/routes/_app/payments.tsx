import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useWatch } from 'react-hook-form'

import { CheckboxField, TextareaField, TextField } from '../../components/form-fields'
import { FormRecordPicker } from '../../components/record-picker'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { gatewayQuery } from '../../features/orders/api'
import { gatewayName } from '../../features/orders/model'
import {
  hasVietQR,
  paymentFormSchema,
  paymentSettingsQuery,
  savePaymentSettings,
  toPaymentForm,
} from '../../features/payments/api'
import { bankOptions } from '../../features/payments/banks'
import { useCan } from '../../lib/auth/auth'
import { withSeen } from '../../lib/crud/seen'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/payments')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, paymentSettingsQuery),
      loadQuery(queryClient, gatewayQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thanh toán // the settings')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: PaymentsPage,
})

function onlineHint(gateway: string) {
  if (gateway === '') {
    return t(
      'Chưa nối cổng thanh toán. Người cài đặt máy chủ thêm tài khoản Stripe của cửa hàng vào file .env, ở mục PAYMENT_GATEWAY.',
    )
  }
  if (gateway === 'fake') return t('Đang nối với cổng thử: không có tiền thật nào được chuyển.')
  return t(
    'Khách trả bằng thẻ hoặc ví điện tử trên trang của {gateway}. Đơn hàng tự ghi nhận đã thu tiền.',
    { gateway: gatewayName(gateway) },
  )
}

function PaymentsPage() {
  const { data: settings } = useSuspenseQuery(paymentSettingsQuery)
  const { data: gateway } = useSuspenseQuery(gatewayQuery)
  const canEdit = useCan('payments.edit')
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
          toast.success(t('Đã lưu cài đặt thanh toán.'))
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
    disabled: (checked && chosen === 1) || (name === 'online' && gateway.name === '' && !checked),
    onCheckedChange: (next: boolean) => setValue(name, next, { shouldDirty: true }),
  })

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={t('Thanh toán // the settings')}
        description={t(
          'Các cách trả tiền khách chọn được khi đặt hàng trên trang bán hàng. Với đơn nhân viên tạo, bạn vẫn ghi nhận được mọi cách trả.',
        )}
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection
            title={t('Cách trả tiền')}
            description={
              chosen === 1
                ? t('Cần ít nhất một cách, nên cách đang bật này chưa tắt được.')
                : undefined
            }
          >
            <CheckboxField
              label={t('Trả tiền khi nhận hàng')}
              hint={t('Khách trả tiền mặt cho người giao hàng.')}
              {...method('cod', cod)}
            />
            <CheckboxField
              label={t('Chuyển khoản ngân hàng')}
              hint={
                vietQR
                  ? t(
                      'Khách quét mã QR có sẵn số tiền và nội dung. Khi tiền về, bạn ghi nhận ở trang đơn hàng.',
                    )
                  : t(
                      'Khách làm theo hướng dẫn của bạn. Khi tiền về, bạn ghi nhận ở trang đơn hàng.',
                    )
              }
              {...method('bankTransfer', bankTransfer)}
            />
            <CheckboxField
              label={t('Thanh toán online')}
              hint={onlineHint(gateway.name)}
              {...method('online', online)}
            />
          </FormSection>
          {bankTransfer && (
            <FormSection
              title={t('Nhận chuyển khoản')}
              description={
                vietQR
                  ? t(
                      'Dùng để tạo mã VietQR. Hãy kiểm tra kỹ: khách chuyển thẳng vào tài khoản này.',
                    )
                  : t(
                      'Khách đọc phần này ở trang đơn hàng, cùng số tiền và mã đơn cần ghi khi chuyển.',
                    )
              }
            >
              {vietQR && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormRecordPicker
                    label={t('Ngân hàng')}
                    emptyLabel={t('Tìm ngân hàng')}
                    className="sm:col-span-2"
                    options={bankOptions}
                    control={control}
                    name="bankBin"
                    error={errors.bankBin?.message}
                  />
                  <TextField
                    label={t('Số tài khoản')}
                    autoComplete="off"
                    error={errors.bankAccount?.message}
                    {...register('bankAccount')}
                  />
                  <TextField
                    label={t('Tên chủ tài khoản')}
                    autoComplete="off"
                    error={errors.bankHolder?.message}
                    {...register('bankHolder')}
                  />
                </div>
              )}
              <TextareaField
                label={vietQR ? t('Dặn thêm khách') : t('Hướng dẫn chuyển khoản')}
                hint={
                  vietQR
                    ? t('Không bắt buộc. Hiện ngay dưới số tài khoản.')
                    : t(
                        'Viết bằng ngôn ngữ của khách: tên ngân hàng, số tài khoản, tên người nhận, hoặc số PayNow, IBAN.',
                      )
                }
                error={errors.transferGuide?.message}
                {...register('transferGuide')}
              />
            </FormSection>
          )}
        </fieldset>
        <FormFooter
          needs="payments.edit"
          dirty={isDirty}
          saving={save.isPending}
          error={save.error}
          submitLabel={t('Lưu thay đổi')}
          onDiscard={discard}
        />
      </form>
    </div>
  )
}
