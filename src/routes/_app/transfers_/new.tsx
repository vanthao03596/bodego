import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../components/button'
import { FormDateField } from '../../../components/date-field'
import { FormSelectField, recordOptions, TextField } from '../../../components/form-fields'
import { CloseIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FormNumberInput } from '../../../components/number-input'
import { FormFooter, FormSection, RecordHeader, RecordPending } from '../../../components/record'
import { SearchPicker } from '../../../components/search-picker'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery, inventoryResource } from '../../../features/inventory/api'
import { variantName } from '../../../features/products/model'
import { transfersResource } from '../../../features/transfers/api'
import { supplierLabel, transferFormSchema } from '../../../features/transfers/model'
import type { TransferForm } from '../../../features/transfers/model'
import { useCan } from '../../../lib/auth/auth'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { useOnceKey } from '../../../lib/use-once-key'
import { useZodForm } from '../../../lib/use-zod-form'

export const Route = createFileRoute('/_app/transfers_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Tạo phiếu chuyển', 'Chuyển kho') }] }),
  pendingComponent: RecordPending,
  component: NewTransferPage,
})

const blank: TransferForm = {
  fromLocationId: '',
  toLocationId: '',
  reference: '',
  expectedOn: '',
  items: [],
}

function NewTransferPage() {
  const navigate = Route.useNavigate()
  const canEdit = useCan('inventory.transfer')
  const key = useOnceKey()
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const create = useMutation(transfersResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: transferFormSchema,
    values: blank,
    serverError: create.error,
    onSubmit: (values) =>
      create.mutate(
        { key, ...values },
        {
          onSuccess: async ({ id }) => {
            toast.success(`Đã tạo phiếu chuyển #${id}.`)
            await navigate({
              to: '/transfers/$transferId',
              params: { transferId: id },
              replace: true,
              ignoreBlocker: true,
            })
          },
        },
      ),
  })
  const items = useFieldArray({ control, name: 'items', keyName: 'key' })
  const from = Number(useWatch({ control, name: 'fromLocationId' })) || undefined

  return (
    <div className="space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/transfers" variant="ghost" size="sm" className="flush-l">
            Tất cả phiếu chuyển
          </ButtonLink>
        }
        title="Tạo phiếu chuyển"
        description="Hàng được tính là sắp về cho đến khi bạn nhận. Nếu chuyển từ địa điểm khác, hàng rời kho ở đó ngay."
      />
      <form onSubmit={submit} noValidate>
        <fieldset
          disabled={saving || !canEdit}
          className="grid min-w-0 items-start gap-page lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        >
          <FormSection title="Sản phẩm">
            <SearchPicker
              label="Thêm sản phẩm"
              placeholder="Tên hoặc SKU"
              query={(q) =>
                inventoryResource.queries.list({
                  q,
                  locationId: from,
                  sort: 'product',
                  pageSize: 25,
                })
              }
              items={(page) => page.items}
              option={(item) => ({
                key: String(item.id),
                label: variantName(item.productTitle, item.variantTitle),
                detail: `còn ${formatCount(item.available)}`,
              })}
              exclude={items.fields.map(({ inventoryItemId }) => String(inventoryItemId))}
              onPick={(item) =>
                items.append(
                  {
                    inventoryItemId: item.id,
                    label: variantName(item.productTitle, item.variantTitle),
                    quantity: '1',
                  },
                  { shouldFocus: false },
                )
              }
              error={errors.items?.message ?? errors.items?.root?.message}
            />
            {items.fields.length > 0 && (
              <ul className="divide-y divide-divider text-sm">
                {items.fields.map((item, index) => (
                  <li key={item.key} className="flex items-center gap-3 py-3">
                    <p className="min-w-0 flex-1 font-medium">{item.label}</p>
                    <FormNumberInput
                      aria-label={`Số lượng ${item.label}`}
                      invalid={errors.items?.[index]?.quantity !== undefined}
                      className="w-24"
                      align="right"
                      control={control}
                      name={`items.${index}.quantity`}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Bỏ ${item.label}`}
                      onClick={() => items.remove(index)}
                    >
                      <CloseIcon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
          <FormSection title="Phiếu chuyển">
            <FormSelectField
              label="Từ"
              control={control}
              name="fromLocationId"
              options={[{ value: '', label: supplierLabel }, ...recordOptions(locations.items)]}
            />
            <FormSelectField
              label="Đến"
              control={control}
              name="toLocationId"
              error={errors.toLocationId?.message}
              options={[{ value: '', label: 'Chọn' }, ...recordOptions(locations.items)]}
            />
            <FormDateField
              label="Ngày dự kiến"
              control={control}
              name="expectedOn"
              error={errors.expectedOn?.message}
            />
            <TextField
              label="Mã tham chiếu"
              autoComplete="off"
              hint="Số hóa đơn, mã vận đơn hoặc tên nhà cung cấp."
              error={errors.reference?.message}
              {...register('reference')}
            />
          </FormSection>
        </fieldset>
        <FormFooter
          needs="inventory.transfer"
          dirty={isDirty}
          saving={saving}
          error={create.error}
          submitLabel="Tạo phiếu chuyển"
        />
      </form>
    </div>
  )
}
