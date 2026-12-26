import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../components/button'
import { SelectField, TextField } from '../../../components/form-fields'
import { CloseIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FormFooter, FormSection, RecordHeader, RecordPending } from '../../../components/record'
import { SearchPicker } from '../../../components/search-picker'
import { inputStyles } from '../../../components/styles'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery, inventoryResource } from '../../../features/inventory/api'
import { variantName } from '../../../features/products/model'
import { transfersResource } from '../../../features/transfers/api'
import { supplierLabel, transferFormSchema } from '../../../features/transfers/model'
import type { TransferForm } from '../../../features/transfers/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { useOnceKey } from '../../../lib/use-once-key'
import { useZodForm } from '../../../lib/use-zod-form'
import { cn } from '../../../lib/utils'

export const Route = createFileRoute('/_app/transfers_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('New transfer', 'Transfers') }] }),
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
  const canEdit = useCanEdit()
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
            toast.success(`Created transfer #${id}.`)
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
    <div className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/transfers" variant="ghost" size="sm" className="-ml-2.5">
            All transfers
          </ButtonLink>
        }
        title="New transfer"
        description="It counts as incoming until you receive it. From another location, it leaves the stock there right away."
      />
      <form onSubmit={submit} noValidate>
        <fieldset
          disabled={saving || !canEdit}
          className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        >
          <FormSection title="Products">
            <SearchPicker
              label="Add a product"
              placeholder="Name or SKU"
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
                detail: `${formatCount(item.available)} available`,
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
              <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
                {items.fields.map((item, index) => (
                  <li key={item.key} className="flex items-center gap-3 py-3">
                    <p className="min-w-0 flex-1 font-medium">{item.label}</p>
                    <input
                      aria-label={`Quantity of ${item.label}`}
                      inputMode="numeric"
                      autoComplete="off"
                      aria-invalid={errors.items?.[index]?.quantity ? true : undefined}
                      className={cn(inputStyles, 'w-24 text-right aria-invalid:border-red-500')}
                      {...register(`items.${index}.quantity`)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${item.label}`}
                      onClick={() => items.remove(index)}
                    >
                      <CloseIcon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
          <FormSection title="Transfer">
            <SelectField label="From" {...register('fromLocationId')}>
              <option value="">{supplierLabel}</option>
              {locations.items.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="To"
              error={errors.toLocationId?.message}
              {...register('toLocationId')}
            >
              <option value="">Choose</option>
              {locations.items.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Expected on"
              type="date"
              error={errors.expectedOn?.message}
              {...register('expectedOn')}
            />
            <TextField
              label="Reference"
              autoComplete="off"
              hint="An invoice or tracking number, or the supplier's name."
              error={errors.reference?.message}
              {...register('reference')}
            />
          </FormSection>
        </fieldset>
        <FormFooter
          dirty={isDirty}
          saving={saving}
          error={create.error}
          submitLabel="Create transfer"
        />
      </form>
    </div>
  )
}
