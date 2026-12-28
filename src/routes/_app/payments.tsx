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

export const Route = createFileRoute('/_app/payments')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, paymentSettingsQuery),
      loadQuery(queryClient, gatewayQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle('Thanh toán') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: PaymentsPage,
})

function onlineHint(gateway: string) {
  if (gateway === '') {
    return 'Chưa nối cổng thanh toán. Người cài đặt máy chủ thêm tài khoản Stripe của cửa hàng vào file .env, ở mục PAYMENT_GATEWAY.'
  }
  if (gateway === 'fake') return 'Đang nối với cổng thử: không có tiền thật nào được chuyển.'
  return `Khách trả bằng thẻ hoặc ví điện tử trên trang của ${gatewayName(gateway)}. Đơn hàng tự ghi nhận đã thu tiền.`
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
          toast.success('Đã lưu cài đặt thanh toán.')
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
        title="Thanh toán"
        description="Các cách trả tiền khách chọn được khi đặt hàng trên trang bán hàng. Với đơn nhân viên tạo, bạn vẫn ghi nhận được mọi cách trả."
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection
            title="Cách trả tiền"
            description={
              chosen === 1
                ? 'Cần ít nhất một cách, nên cách đang bật này chưa tắt được.'
                : undefined
            }
          >
            <CheckboxField
              label="Trả tiền khi nhận hàng"
              hint="Khách trả tiền mặt cho người giao hàng."
              {...method('cod', cod)}
            />
            <CheckboxField
              label="Chuyển khoản ngân hàng"
              hint={
                vietQR
                  ? 'Khách quét mã QR có sẵn số tiền và nội dung. Khi tiền về, bạn ghi nhận ở trang đơn hàng.'
                  : 'Khách làm theo hướng dẫn của bạn. Khi tiền về, bạn ghi nhận ở trang đơn hàng.'
              }
              {...method('bankTransfer', bankTransfer)}
            />
            <CheckboxField
              label="Thanh toán online"
              hint={onlineHint(gateway.name)}
              {...method('online', online)}
            />
          </FormSection>
          {bankTransfer && (
            <FormSection
              title="Nhận chuyển khoản"
              description={
                vietQR
                  ? 'Dùng để tạo mã VietQR. Hãy kiểm tra kỹ: khách chuyển thẳng vào tài khoản này.'
                  : 'Khách đọc phần này ở trang đơn hàng, cùng số tiền và mã đơn cần ghi khi chuyển.'
              }
            >
              {vietQR && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormRecordPicker
                    label="Ngân hàng"
                    emptyLabel="Tìm ngân hàng"
                    className="sm:col-span-2"
                    options={bankOptions}
                    control={control}
                    name="bankBin"
                    error={errors.bankBin?.message}
                  />
                  <TextField
                    label="Số tài khoản"
                    autoComplete="off"
                    error={errors.bankAccount?.message}
                    {...register('bankAccount')}
                  />
                  <TextField
                    label="Tên chủ tài khoản"
                    autoComplete="off"
                    error={errors.bankHolder?.message}
                    {...register('bankHolder')}
                  />
                </div>
              )}
              <TextareaField
                label={vietQR ? 'Dặn thêm khách' : 'Hướng dẫn chuyển khoản'}
                hint={
                  vietQR
                    ? 'Không bắt buộc. Hiện ngay dưới số tài khoản.'
                    : 'Viết bằng ngôn ngữ của khách: tên ngân hàng, số tài khoản, tên người nhận, hoặc số PayNow, IBAN.'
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
          submitLabel="Lưu thay đổi"
          onDiscard={discard}
        />
      </form>
    </div>
  )
}
