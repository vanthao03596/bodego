import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { memo, useRef, useState } from 'react'
import { useController, useFieldArray, useWatch } from 'react-hook-form'
import type { Control, UseFormRegister } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { FormDateField } from '../../../../components/date-field'
import {
  FormCheckboxField,
  FormSelectField,
  recordOptions,
  TextField,
  TextareaField,
} from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { Input } from '../../../../components/input'
import { FormNumberField, FormNumberInput } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { RecordPicker } from '../../../../components/record-picker'
import { SearchPicker } from '../../../../components/search-picker'
import type { SheetColumn } from '../../../../components/sheet'
import { SheetDialog } from '../../../../components/sheet/dialog'
import { allLocationsQuery } from '../../../../features/inventory/api'
import { variantName } from '../../../../features/products/model'
import { purchaseItemSearch } from '../../../../features/purchase-orders/api'
import {
  chargeKindLabels,
  chargeKinds,
  costField,
  formTotals,
  lastCost,
  lineTotals,
  purchaseFormSchema,
  quantityField,
  taxField,
} from '../../../../features/purchase-orders/model'
import type {
  PurchaseForm as Values,
  PurchaseInput,
  PurchaseOrder,
} from '../../../../features/purchase-orders/model'
import { activeSuppliersQuery, suppliersWith } from '../../../../features/suppliers/api'
import { paymentTermsOptions } from '../../../../features/suppliers/model'
import { createSupplier } from '../../../../features/suppliers/supplier-dialog'
import { useCan } from '../../../../lib/auth/auth'
import { formatCount, plainCount, taxName } from '../../../../lib/format'
import { formatMoney, moneyText, tidyMoney } from '../../../../lib/money'
import { percentText } from '../../../../lib/numbers'
import { useZodForm } from '../../../../lib/use-zod-form'
import { cn } from '../../../../lib/utils'
import { t } from '../../../../lib/text'

type LineRow = Values['lines'][number]
type FormControl = Control<Values, unknown, PurchaseInput>

const errorOf = (field: typeof quantityField) => (text: string) =>
  text === '' ? undefined : field.safeParse(text).error?.issues[0].message
const sheetColumns: Array<SheetColumn<LineRow>> = [
  { id: 'label', header: t('Sản phẩm // one'), text: (row) => row.label },
  { id: 'sku', header: 'SKU', text: (row) => row.sku },
  {
    id: 'supplierSku',
    header: t('Mã của nhà cung cấp'),
    text: (row) => row.supplierSku,
    error: (text) => (text.length > 100 ? t('Nhập tối đa 100 ký tự.') : undefined),
  },
  {
    id: 'quantity',
    header: t('Số lượng'),
    align: 'right',
    text: (row) => row.quantity,
    format: plainCount,
    error: errorOf(quantityField),
  },
  {
    id: 'unitCost',
    header: t('Giá nhập'),
    align: 'right',
    className: 'min-w-28',
    text: (row) => row.unitCost,
    format: tidyMoney,
    error: errorOf(costField),
  },
  {
    id: 'taxRate',
    get header() {
      return `${taxName()} (%)`
    },
    align: 'right',
    text: (row) => row.taxRate,
    error: errorOf(taxField),
  },
]
const sheetFields = ['supplierSku', 'quantity', 'unitCost', 'taxRate'] as const

interface PurchaseLineProps {
  control: FormControl
  register: UseFormRegister<Values>
  index: number
  label: string
  sku: string
  quantityError: string | undefined
  costError: string | undefined
  taxError: string | undefined
  onRemove: (index: number) => void
}

/** On its own, because the form renders on the first edit of each box, and there can be 500 rows. */
const PurchaseLine = memo(function PurchaseLine({
  control,
  register,
  index,
  label,
  sku,
  quantityError,
  costError,
  taxError,
  onRemove,
}: PurchaseLineProps) {
  return (
    <tr className="align-top">
      <th scope="row" className="py-3 pr-3 font-medium">
        {label}
        {sku && <span className="block text-xs font-normal text-muted-foreground">{sku}</span>}
      </th>
      <td data-heading={t('Mã của nhà cung cấp')} className="py-1.5 pr-3">
        <Input
          aria-label={t('Mã của nhà cung cấp, {name}', { name: label })}
          autoComplete="off"
          className="max-md:w-full md:w-28"
          {...register(`lines.${index}.supplierSku`)}
        />
      </td>
      {(
        [
          ['quantity', t('Số lượng'), 'whole', 'md:w-20', quantityError],
          ['unitCost', t('Giá nhập'), 'money', 'md:w-28', costError],
          ['taxRate', `${taxName()} (%)`, 'rate', 'md:w-16', taxError],
        ] as const
      ).map(([field, heading, kind, width, error]) => (
        <td key={field} data-heading={heading} className="py-1.5 pr-3">
          <FormNumberInput
            aria-label={`${heading}, ${label}`}
            invalid={error !== undefined}
            className={cn('max-md:w-full', width)}
            align="right"
            control={control}
            name={`lines.${index}.${field}`}
            kind={kind}
          />
          {error && <p className="mt-1 max-w-28 text-xs text-danger">{error}</p>}
        </td>
      ))}
      <td
        data-heading={t('Thành tiền')}
        className="py-3 pr-3 whitespace-nowrap tabular-nums md:text-right"
      >
        <LineTotal control={control} index={index} />
      </td>
      <td data-corner className="py-2 text-right">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('Bỏ {name}', { name: label })}
          onClick={() => onRemove(index)}
        >
          <CloseIcon />
        </Button>
      </td>
    </tr>
  )
})

function LineTotal({ control, index }: { control: FormControl; index: number }) {
  const line = useWatch({ control, name: `lines.${index}` }) as LineRow | undefined
  const taxIncluded = useWatch({ control, name: 'taxIncluded' })
  return line ? formatMoney(lineTotals(line, taxIncluded).goods) : null
}

function Totals({ control }: { control: FormControl }) {
  const [lines, charges, taxIncluded] = useWatch({
    control,
    name: ['lines', 'charges', 'taxIncluded'],
  })
  const { goods, tax, quantity, total } = formTotals({ lines, charges, taxIncluded })
  return (
    <dl className="grid gap-2 border-t border-divider pt-4 text-sm tabular-nums">
      <div className="flex justify-between gap-4">
        <dt>{t('Tiền hàng ({count} món)', { count: formatCount(quantity) })}</dt>
        <dd>{formatMoney(goods)}</dd>
      </div>
      {!taxIncluded && (
        <div className="flex justify-between gap-4">
          <dt>{taxName()}</dt>
          <dd>{formatMoney(tax)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-4 text-base font-semibold">
        <dt>{t('Tổng cộng')}</dt>
        <dd>{formatMoney(total)}</dd>
      </div>
      {taxIncluded && (
        <div className="flex justify-between gap-4">
          <dt>{t('Trong đó {tax}', { tax: taxName() })}</dt>
          <dd>{formatMoney(tax)}</dd>
        </div>
      )}
    </dl>
  )
}

interface PurchaseOrderFormProps {
  values: Values
  /** The draft being edited. */
  record?: PurchaseOrder
  /** It can be ordered as it is, without edits. */
  ready?: boolean
  saving: boolean
  error: Error | null
  onSubmit: (
    /** With `place` when it's to be ordered. */
    values: PurchaseInput,
    changes: Partial<PurchaseInput>,
    reset: (saved: Values) => void,
    opened: PurchaseOrder | undefined,
  ) => void
}

/** A purchase order that isn't ordered yet. */
export function PurchaseOrderForm({
  values,
  record,
  ready,
  saving,
  error,
  onSubmit,
}: PurchaseOrderFormProps) {
  const canEdit = useCan('purchases.edit')
  const queryClient = useQueryClient()
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const { data: suppliers } = useSuspenseQuery(activeSuppliersQuery)
  const [filling, setFilling] = useState(false)
  /** What to do once the person is sure, and what they are to be sure of. */
  const [asking, setAsking] = useState<{ about: string; order: () => void } | null>(null)
  /** Which button was pressed. */
  const asDraft = useRef(false)
  const {
    register,
    control,
    submit,
    discard,
    getValues,
    setValue,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: purchaseFormSchema,
    values,
    record,
    serverError: error,
    onSubmit: (order: PurchaseInput, changes: Partial<PurchaseInput>, reset, opened) => {
      if (asDraft.current) return onSubmit(order, changes, reset, opened)
      const units = order.lines.reduce((sum, { quantity }) => sum + quantity, 0)
      const to = locations.items.find(({ id }) => id === order.toLocationId)?.name ?? ''
      setAsking({
        about: t(
          '{count} món sẽ được tính là hàng đang về {to}. Sản phẩm, số lượng và giá không sửa được nữa.',
          { count: formatCount(units), to },
        ),
        order: () => {
          // All of it, also what wasn't edited: it's ordered as it was here, or not at all.
          const placed = { ...order, place: true } as const
          onSubmit(placed, placed, reset, opened)
        },
      })
    },
  })
  const lines = useFieldArray({ control, name: 'lines', keyName: 'key' })
  const charges = useFieldArray({ control, name: 'charges', keyName: 'key' })
  const { value, onChange, ...supplierField } = useController({ control, name: 'supplierId' }).field
  const supplierId = Number(value) || undefined

  const pickSupplier = (id: number | null) => {
    // Read from the cache: one that was just added is there before this renders again.
    const known = queryClient.getQueryData(activeSuppliersQuery.queryKey)?.items ?? []
    const termsOf = (one: number | null | undefined) =>
      known.find((other) => other.id === one)?.paymentTerms ?? ''
    // Terms that the person chose themselves stay.
    if (['', termsOf(supplierId)].includes(getValues('paymentTerms'))) {
      setValue('paymentTerms', termsOf(id), { shouldDirty: true })
    }
    onChange(id === null ? '' : String(id))
  }

  return (
    <form
      onSubmit={(event) => {
        asDraft.current = false
        submit(event)
      }}
      noValidate
    >
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <div className="min-w-0 space-y-page">
          <FormSection title={t('Sản phẩm')}>
            <SearchPicker
              label={t('Thêm sản phẩm')}
              placeholder={t('Tên, SKU hoặc mã của nhà cung cấp')}
              query={(q) => purchaseItemSearch(q, supplierId)}
              items={(page) => page.items}
              option={(item) => ({
                key: String(item.id),
                label: variantName(item.productTitle, item.variantTitle),
                detail:
                  t('còn {count}', { count: formatCount(item.onHand) }) +
                  (item.incoming > 0
                    ? t(', đang về {count}', { count: formatCount(item.incoming) })
                    : ''),
              })}
              exclude={lines.fields.map(({ inventoryItemId }) => String(inventoryItemId))}
              onPick={(item) =>
                lines.append(
                  {
                    inventoryItemId: item.id,
                    label: variantName(item.productTitle, item.variantTitle),
                    sku: item.sku,
                    supplierSku: item.supplierSku,
                    quantity: '1',
                    unitCost: moneyText(lastCost(item, getValues('taxIncluded'))),
                    // Mostly it's the same for the whole order.
                    taxRate:
                      item.taxRateBps === null
                        ? (getValues('lines').at(-1)?.taxRate ?? '0')
                        : percentText(item.taxRateBps),
                  },
                  { shouldFocus: false },
                )
              }
              error={errors.lines?.message ?? errors.lines?.root?.message}
            />
            {lines.fields.length > 1 && (
              <Button className="justify-self-start max-md:hidden" onClick={() => setFilling(true)}>
                {t('Nhập nhanh')}
              </Button>
            )}
            {filling && (
              <SheetDialog
                title={t('Nhập nhanh số lượng và giá')}
                columns={sheetColumns}
                rows={getValues('lines')}
                rowLabel={(row) => row.label}
                onApply={(index, texts) => {
                  for (const field of sheetFields) {
                    const text = texts[field]
                    if (text === undefined) continue
                    setValue(`lines.${index}.${field}`, text, {
                      shouldDirty: true,
                      shouldValidate: errors.lines !== undefined,
                    })
                  }
                }}
                onClose={() => setFilling(false)}
              />
            )}
            {lines.fields.length > 0 && (
              <div className="relative -mx-card overflow-x-auto px-card">
                <table className="stacked-table w-full text-left text-sm md:min-w-[42rem]">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      {[
                        t('Sản phẩm // one'),
                        t('Mã của NCC'),
                        t('Số lượng'),
                        t('Giá nhập'),
                        `${taxName()} (%)`,
                      ].map((heading) => (
                        <th key={heading} scope="col" className="pr-3 pb-1.5 font-medium">
                          {heading}
                        </th>
                      ))}
                      <th scope="col" className="pr-3 pb-1.5 text-right font-medium">
                        {t('Thành tiền')}
                      </th>
                      <th scope="col">
                        <span className="sr-only">{t('Bỏ')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.fields.map((line, index) => (
                      <PurchaseLine
                        key={line.key}
                        control={control}
                        register={register}
                        index={index}
                        label={line.label}
                        sku={line.sku}
                        quantityError={errors.lines?.[index]?.quantity?.message}
                        costError={errors.lines?.[index]?.unitCost?.message}
                        taxError={errors.lines?.[index]?.taxRate?.message}
                        onRemove={lines.remove}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </FormSection>
          <FormSection
            title={t('Chi phí và tổng tiền')}
            description={t(
              'Chi phí và giảm giá của cả đơn được chia vào giá vốn từng sản phẩm theo giá trị.',
            )}
          >
            {charges.fields.map((charge, index) => (
              <div
                key={charge.key}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-3"
              >
                <FormSelectField
                  label={t('Loại')}
                  control={control}
                  name={`charges.${index}.kind`}
                  options={chargeKinds.map((kind) => ({
                    value: kind,
                    label: chargeKindLabels[kind],
                  }))}
                />
                <FormNumberField
                  label={t('Số tiền')}
                  error={errors.charges?.[index]?.amount?.message}
                  control={control}
                  name={`charges.${index}.amount`}
                  kind="money"
                  align="right"
                />
                <Button
                  variant="ghost"
                  className="mt-label"
                  aria-label={t('Bỏ khoản này')}
                  onClick={() => charges.remove(index)}
                >
                  <CloseIcon />
                </Button>
              </div>
            ))}
            {errors.charges?.message && (
              <p role="alert" className="text-sm text-danger">
                {errors.charges.message}
              </p>
            )}
            {charges.fields.length < 20 && (
              <Button
                className="justify-self-start"
                onClick={() =>
                  charges.append(
                    { kind: 'shipping', amount: '' },
                    { focusName: `charges.${charges.fields.length}.amount` },
                  )
                }
              >
                <PlusIcon />
                {t('Thêm chi phí hoặc giảm giá')}
              </Button>
            )}
            <FormCheckboxField
              label={t('Giá nhập đã gồm {tax}', { tax: taxName() })}
              hint={t('Nếu không chọn, {tax} được cộng thêm vào tiền hàng.', { tax: taxName() })}
              control={control}
              name="taxIncluded"
            />
            <FormCheckboxField
              label={t('Tính {tax} vào giá vốn', { tax: taxName() })}
              hint={t('Chọn khi cửa hàng không được khấu trừ hay hoàn {tax} đã trả.', {
                tax: taxName(),
              })}
              control={control}
              name="taxInCost"
            />
            <Totals control={control} />
          </FormSection>
        </div>
        <FormSection title={t('Đơn nhập')}>
          <RecordPicker
            label={t('Nhà cung cấp // one')}
            emptyLabel={t('Tìm hoặc thêm mới')}
            options={suppliersWith(
              suppliers.items,
              record && { id: record.supplierId, name: record.supplier },
            )}
            create={createSupplier}
            error={errors.supplierId?.message}
            {...supplierField}
            value={supplierId ?? null}
            onValueChange={pickSupplier}
          />
          <FormSelectField
            label={t('Nhập về')}
            control={control}
            name="toLocationId"
            error={errors.toLocationId?.message}
            options={[{ value: '', label: t('Chọn') }, ...recordOptions(locations.items)]}
          />
          <FormDateField
            label={t('Ngày dự kiến')}
            control={control}
            name="expectedOn"
            error={errors.expectedOn?.message}
          />
          <FormSelectField
            label={t('Hạn thanh toán')}
            control={control}
            name="paymentTerms"
            options={paymentTermsOptions}
          />
          <TextField
            label={t('Mã tham chiếu')}
            autoComplete="off"
            hint={t('Số đơn hoặc số hóa đơn của nhà cung cấp.')}
            error={errors.reference?.message}
            {...register('reference')}
          />
          <TextareaField label={t('Ghi chú')} error={errors.note?.message} {...register('note')} />
        </FormSection>
      </fieldset>
      <FormFooter
        needs="purchases.edit"
        dirty={isDirty}
        ready={ready}
        saving={saving}
        error={error}
        submitLabel={t('Đặt hàng')}
        secondary={
          <Button
            disabled={!isDirty || saving}
            onClick={(event) => {
              asDraft.current = true
              submit(event)
            }}
          >
            {t('Lưu nháp')}
          </Button>
        }
        onDiscard={discard}
      />
      {asking && (
        <ConfirmDialog
          title={t('Đặt đơn nhập này?')}
          description={asking.about}
          tone="primary"
          confirmLabel={t('Đặt hàng')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null)
            asking.order()
          }}
        />
      )}
    </form>
  )
}
