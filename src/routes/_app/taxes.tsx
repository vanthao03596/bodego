import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Controller, useWatch } from 'react-hook-form'

import { FormCheckboxField } from '../../components/form-fields'
import { FormNumberField } from '../../components/number-input'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import {
  saveTaxSettings,
  taxFormSchema,
  taxModes,
  taxOf,
  taxSettingsQuery,
  toTaxForm,
} from '../../features/taxes/api'
import type { TaxMode } from '../../features/taxes/api'
import { useCan } from '../../lib/auth/auth'
import { formatMoney, moneyAmount, moneyDigits } from '../../lib/money'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'

export const Route = createFileRoute('/_app/taxes')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, taxSettingsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Thuế') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: TaxesPage,
})

const modes: Record<TaxMode, { label: string; hint: string }> = {
  included: {
    label: 'Giá đã gồm thuế',
    hint: 'Khách trả đúng giá niêm yết. Phần thuế được tách ra từ giá bán và phí giao.',
  },
  added: {
    label: 'Giá chưa gồm thuế',
    hint: 'Thuế được cộng thêm vào tiền hàng khi đặt đơn. Phí giao không cộng thuế.',
  },
  none: { label: 'Không tính thuế', hint: 'Đơn hàng không có dòng thuế.' },
}
/** 100.000 ₫ or $100.00. */
const exampleAmount = () => moneyAmount(moneyDigits() === 0 ? 100_000 : 100)

function TaxesPage() {
  const { data: settings } = useSuspenseQuery(taxSettingsQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveTaxSettings)
  const {
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: taxFormSchema,
    values: toTaxForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (values, _changes, reset, opened) =>
      save.mutate(
        { ...values, seen: opened },
        {
          onSuccess: (saved) => {
            reset(toTaxForm(saved))
            toast.success('Đã lưu cài đặt thuế.')
          },
        },
      ),
  })
  const [mode, rate] = useWatch({ control, name: ['mode', 'rate'] })
  const example = exampleAmount()
  const { total, tax } = taxOf(example, mode, rate)

  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title="Thuế"
        description="Áp dụng cho đơn mới. Đổi cài đặt không làm đổi các giá bạn đã nhập."
      />
      <form onSubmit={submit} noValidate>
        <fieldset disabled={save.isPending || !canEdit} className="min-w-0 space-y-page">
          <FormSection title="Bán hàng">
            <Controller
              control={control}
              name="mode"
              render={({ field: { value, onChange, ref, ...field } }) => (
                <RadioGroup
                  {...field}
                  aria-label="Giá bán"
                  value={value}
                  onValueChange={onChange}
                  disabled={save.isPending || !canEdit}
                  className="grid gap-3"
                >
                  {taxModes.map((one) => (
                    <label
                      key={one}
                      htmlFor={`tax-${one}`}
                      className="flex items-start gap-2 text-sm"
                    >
                      <Radio
                        id={`tax-${one}`}
                        value={one}
                        className="mt-0.5"
                        ref={one === value ? ref : undefined}
                      >
                        <RadioIndicator />
                      </Radio>
                      <span>
                        <span className="font-medium">{modes[one].label}</span>
                        <span className="block text-muted-foreground">{modes[one].hint}</span>
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              )}
            />
            {mode !== 'none' && (
              <FormNumberField
                label="Thuế suất (%)"
                className="max-w-40"
                control={control}
                name="rate"
                kind="percent"
                error={errors.rate?.message}
              />
            )}
            <p aria-live="polite" className="rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
              Ví dụ sản phẩm giá {formatMoney(example)}: khách trả {formatMoney(total)}
              {tax > 0 && `, trong đó thuế ${formatMoney(tax)}`}.
            </p>
          </FormSection>
          <FormSection
            title="Nhập hàng"
            description="Đơn nhập mới bắt đầu với các lựa chọn này. Bạn vẫn đổi được trên từng đơn."
          >
            <FormCheckboxField
              control={control}
              name="purchaseIncluded"
              label="Giá nhập đã gồm thuế"
              hint="Chọn khi nhà cung cấp báo giá đã có thuế."
            />
            <FormCheckboxField
              control={control}
              name="purchaseInCost"
              label="Tính thuế vào giá vốn"
              hint="Chọn khi cửa hàng không được khấu trừ hay hoàn thuế đã trả cho nhà cung cấp."
            />
          </FormSection>
        </fieldset>
        <FormFooter
          needs="settings.edit"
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
