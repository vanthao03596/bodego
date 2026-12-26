import { Button as UiButton } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ChoiceField, FormCheckbox, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormFooter, FormSection } from '../../../../components/record'
import { RecordPicker } from '../../../../components/record-picker'
import { RichTextField } from './rich-text-field'
import { useCanEdit } from '../../../../lib/auth/auth'
import { formatCount } from '../../../../lib/format'
import { useZodForm } from '../../../../lib/use-zod-form'
import { cn } from '../../../../lib/utils'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { createCategory } from '../../../../features/categories/category-dialog'
import { allChannelsQuery } from '../../../../features/channels/api'
import { BulkVariantsDialog } from './bulk-variants-dialog'
import { ChannelField } from './channel-field'
import { ImageField } from './image-field'
import {
  productFormSchema,
  productStatusLabels,
  productStatuses,
  toHandle,
} from '../../../../features/products/model'
import type {
  Product,
  ProductForm as Values,
  ProductInput,
} from '../../../../features/products/model'
import { VariantSheetDialog } from './variant-sheet-dialog'
import type { VariantTexts } from './variant-sheet-dialog'
import {
  addOption,
  addValue,
  removeOption,
  removeValue,
  renameOption,
  renameValue,
} from '../../../../features/products/variants'
import type { OptionState } from '../../../../features/products/variants'

interface ProductFormProps {
  values: Values
  /** The product being edited: its stock is shown next to each variant. */
  product?: Product
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: ProductInput,
    changes: Partial<ProductInput>,
    reset: (saved: Values) => void,
  ) => void
}

export function ProductForm({
  values,
  product,
  submitLabel,
  saving,
  error,
  onSubmit,
}: ProductFormProps) {
  const { data: channels } = useSuspenseQuery(allChannelsQuery)
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const canEdit = useCanEdit()
  const [uploading, setUploading] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [quick, setQuick] = useState(false)
  const {
    register,
    control,
    submit,
    setValue,
    getValues,
    formState: { errors, isDirty, dirtyFields },
  } = useZodForm({
    schema: productFormSchema,
    values,
    serverError: error,
    onSubmit: (output, changes, reset) => {
      // They describe each other, so the API takes both or neither.
      if ('options' in changes || 'variants' in changes) {
        changes = { ...changes, options: output.options, variants: output.variants }
      }
      onSubmit(output, changes, reset)
    },
  })
  const attributes = useFieldArray({ control, name: 'attributes' })
  const variants = useFieldArray({ control, name: 'variants', keyName: 'key' })
  const options = useWatch({ control, name: 'options' })

  const change = (next: (state: OptionState) => OptionState) => {
    const state = next({ options: getValues('options'), variants: getValues('variants') })
    setValue('options', state.options, { shouldDirty: true })
    variants.replace(state.variants)
  }

  const fill = (indexes: Array<number>, changes: VariantTexts) => {
    for (const index of indexes) {
      for (const [field, value] of Object.entries(changes)) {
        setValue(`variants.${index}.${field as keyof VariantTexts}`, value, {
          shouldDirty: true,
          shouldValidate: errors.variants !== undefined,
        })
      }
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-6">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <FormSection title="Sản phẩm">
            <TextField
              label="Tên"
              autoComplete="off"
              error={errors.title?.message}
              {...register('title', {
                onChange: (event: { target: { value: string } }) => {
                  // Follows the title until someone edits it, and never on a saved
                  // product, whose address may be linked to already.
                  if (product || dirtyFields.handle) return
                  setValue('handle', toHandle(event.target.value))
                },
              })}
            />
            <TextField
              label="Đường dẫn"
              autoComplete="off"
              hint="Phần cuối trong địa chỉ web của sản phẩm."
              error={errors.handle?.message}
              {...register('handle')}
            />
            <Controller
              control={control}
              name="description"
              render={({ field, fieldState }) => (
                <RichTextField
                  label="Mô tả"
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={saving || !canEdit}
                  error={fieldState.error?.message}
                />
              )}
            />
          </FormSection>
          <FormSection title="Hiển thị">
            <Controller
              control={control}
              name="status"
              render={({ field: { onChange, ...field } }) => (
                <ChoiceField
                  label="Trạng thái"
                  options={productStatuses}
                  labels={productStatusLabels}
                  hint="Chỉ bán được sản phẩm đang bán."
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <Controller
              control={control}
              name="categoryId"
              render={({ field: { onChange, ...field } }) => (
                <RecordPicker
                  label="Danh mục"
                  emptyLabel="Không có"
                  options={categories.items}
                  create={createCategory}
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <Controller
              control={control}
              name="channels"
              render={({ field }) => (
                <ChannelField
                  channels={channels.items}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>

        <FormSection title="Hình ảnh" description="Ảnh đầu tiên hiện trong danh sách.">
          <Controller
            control={control}
            name="images"
            render={({ field, fieldState }) => (
              <ImageField
                value={field.value}
                // From the form, not from this render: uploads finish later.
                onValueChange={(next) => field.onChange(next(getValues('images')))}
                onUploading={setUploading}
                disabled={saving || !canEdit}
                error={fieldState.error?.message}
              />
            )}
          />
        </FormSection>

        <FormSection
          title="Phân loại"
          description="Những gì khách chọn, như kích cỡ hoặc màu. Mỗi cách kết hợp là một biến thể."
        >
          {options.map((option, index) => (
            <OptionRow key={index} option={option} index={index} change={change} />
          ))}
          {errors.options && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errors.options.message ?? 'Mỗi phân loại cần có tên và giá trị.'}
            </p>
          )}
          {options.length < 3 && <NewOption options={options} change={change} />}
        </FormSection>

        <FormSection title={options.length === 0 ? 'Giá và tồn kho' : 'Biến thể'}>
          {(errors.variants?.root?.message ?? errors.variants?.message) && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {errors.variants?.root?.message ?? errors.variants?.message}
            </p>
          )}
          {variants.fields.length > 1 && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setBulk(true)}>
                Sửa nhiều biến thể
              </Button>
              <Button size="sm" className="max-md:hidden" onClick={() => setQuick(true)}>
                Nhập nhanh
              </Button>
            </div>
          )}
          {quick && (
            <VariantSheetDialog
              variants={getValues('variants')}
              onApply={(index, values) => fill([index], values)}
              onClose={() => setQuick(false)}
            />
          )}
          {bulk && (
            <BulkVariantsDialog
              options={options}
              variants={getValues('variants')}
              onApply={fill}
              onClose={() => setBulk(false)}
            />
          )}
          <div className="relative -mx-5 overflow-x-auto px-5">
            <table className="stacked-table w-full text-left text-sm">
              <thead className="text-xs text-gray-600 dark:text-gray-400">
                <tr>
                  {options.length > 0 && <Heading>Biến thể</Heading>}
                  <Heading>Giá</Heading>
                  <Heading>Giá so sánh</Heading>
                  <Heading>Giá vốn</Heading>
                  <Heading>SKU</Heading>
                  <Heading>Cân nặng (g)</Heading>
                  <Heading center>Theo dõi tồn kho</Heading>
                  <Heading center>Bán khi hết hàng</Heading>
                  <Heading center>Cần giao hàng</Heading>
                  <Heading center>Tính thuế</Heading>
                  <Heading>{product ? 'Có thể bán' : 'Tồn kho'}</Heading>
                  {options.length > 0 && (
                    <th scope="col">
                      <span className="sr-only">Bỏ</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {variants.fields.map((variant, index) => {
                  const name = variant.optionValues.join(' / ')
                  const of = (label: string) => (name ? `${label}, ${name}` : label)
                  const rowErrors = errors.variants?.[index]
                  const saved = product?.variants.find(({ id }) => id === variant.id)
                  return (
                    <tr key={variant.key} className="align-top">
                      {options.length > 0 && (
                        <th scope="row" className="py-2.5 pr-3 font-medium whitespace-nowrap">
                          {name}
                        </th>
                      )}
                      <Cell
                        heading="Giá"
                        label={of('Giá')}
                        inputMode="numeric"
                        error={rowErrors?.price?.message}
                        {...register(`variants.${index}.price`)}
                      />
                      <Cell
                        heading="Giá so sánh"
                        label={of('Giá so sánh')}
                        inputMode="numeric"
                        error={rowErrors?.compareAtPrice?.message}
                        {...register(`variants.${index}.compareAtPrice`)}
                      />
                      <Cell
                        heading="Giá vốn"
                        label={of('Giá vốn')}
                        inputMode="numeric"
                        error={rowErrors?.unitCost?.message}
                        {...register(`variants.${index}.unitCost`)}
                      />
                      <Cell
                        heading="SKU"
                        label={of('SKU')}
                        error={rowErrors?.sku?.message}
                        {...register(`variants.${index}.sku`)}
                      />
                      <Cell
                        heading="Cân nặng (g)"
                        label={of('Cân nặng (gam)')}
                        inputMode="numeric"
                        narrow
                        error={rowErrors?.weightG?.message}
                        {...register(`variants.${index}.weightG`)}
                      />
                      {(
                        [
                          ['tracked', 'Theo dõi tồn kho'],
                          ['oversell', 'Bán khi hết hàng'],
                          ['requiresShipping', 'Cần giao hàng'],
                          ['taxable', 'Tính thuế'],
                        ] as const
                      ).map(([field, label]) => (
                        <td key={field} data-heading={label} className="px-2 py-3 text-center">
                          <FormCheckbox
                            aria-label={of(label)}
                            control={control}
                            name={`variants.${index}.${field}`}
                          />
                        </td>
                      ))}
                      {saved ? (
                        <td
                          data-heading="Có thể bán"
                          className="px-2 py-2.5 text-right tabular-nums"
                        >
                          {saved.tracked ? (
                            <Link
                              to="/inventory/$itemId"
                              params={{ itemId: saved.inventoryItemId }}
                              className="text-blue-600 hover:underline dark:text-blue-400"
                            >
                              {formatCount(saved.available)}
                            </Link>
                          ) : (
                            <span className="text-gray-500 dark:text-gray-400">Không theo dõi</span>
                          )}
                        </td>
                      ) : (
                        <Cell
                          heading="Tồn kho"
                          label={of('Tồn kho')}
                          inputMode="numeric"
                          narrow
                          error={rowErrors?.initialStock?.message}
                          {...register(`variants.${index}.initialStock`)}
                        />
                      )}
                      {options.length > 0 && (
                        <td data-corner className="py-1.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Bỏ ${name}`}
                            onClick={() => variants.remove(index)}
                          >
                            <CloseIcon />
                          </Button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </FormSection>

        <FormSection
          title="Thông tin thêm"
          description="Thông tin như chất liệu hoặc thương hiệu. Bộ sưu tập có thể chọn sản phẩm theo thông tin này."
        >
          {attributes.fields.map((field, index) => (
            <div key={field.id} className="flex items-end gap-3">
              <TextField
                label="Tên"
                autoComplete="off"
                className="min-w-0 flex-1"
                {...register(`attributes.${index}.name`)}
              />
              <TextField
                label="Giá trị"
                autoComplete="off"
                className="min-w-0 flex-1"
                {...register(`attributes.${index}.value`)}
              />
              <Button
                variant="ghost"
                aria-label="Bỏ thông tin này"
                onClick={() => attributes.remove(index)}
              >
                <CloseIcon />
              </Button>
            </div>
          ))}
          {errors.attributes?.message && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errors.attributes.message}
            </p>
          )}
          <Button
            size="sm"
            className="justify-self-start"
            onClick={() => attributes.append({ name: '', value: '' })}
          >
            <PlusIcon />
            Thêm thông tin
          </Button>
        </FormSection>
      </fieldset>
      <FormFooter
        dirty={isDirty}
        saving={saving}
        waiting={uploading}
        error={error}
        submitLabel={submitLabel}
      />
    </form>
  )
}

function Heading({ center = false, children }: { center?: boolean; children: string }) {
  return (
    <th
      scope="col"
      className={cn(
        'px-2 pb-1.5 font-medium whitespace-nowrap first:pl-0',
        center && 'text-center',
      )}
    >
      {children}
    </th>
  )
}

function Cell({
  heading,
  label,
  error,
  narrow = false,
  ...props
}: React.ComponentProps<typeof Input> & {
  /** Of the column, which a phone shows in every cell. */
  heading: string
  label: string
  error?: string
  narrow?: boolean
}) {
  return (
    <td data-heading={heading} className="px-2 py-1.5 first:pl-0">
      <Input
        aria-label={label}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        className={cn('max-md:w-full', narrow ? 'w-20' : 'w-28')}
        {...props}
      />
      {error && <p className="mt-1 text-xs text-(--ui-destructive)">{error}</p>}
    </td>
  )
}

type Change = (next: (state: OptionState) => OptionState) => void

function OptionRow({
  option,
  index,
  change,
}: {
  option: OptionState['options'][number]
  index: number
  change: Change
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const value = draft.trim()
    if (value) change((state) => addValue(state, index, value))
    setDraft('')
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-md border border-gray-200 p-3 dark:border-gray-800">
      <div className="flex items-end justify-between gap-3">
        <TextField
          label="Phân loại"
          autoComplete="off"
          className="min-w-0"
          value={option.name}
          onChange={(event) => change((state) => renameOption(state, index, event.target.value))}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => change((state) => removeOption(state, index))}
        >
          Bỏ phân loại
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {option.values.map((value) => (
          <ValueInput
            key={value}
            value={value}
            onRename={(next) => change((state) => renameValue(state, index, value, next))}
            onRemove={() => change((state) => removeValue(state, index, value))}
          />
        ))}
        <Input
          aria-label={`Giá trị mới cho ${option.name}`}
          placeholder="Thêm giá trị"
          autoComplete="off"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            add()
          }}
          className="w-32"
        />
      </div>
    </div>
  )
}

/** Renames when the box is left, so half-typed names never reach the variants. */
function ValueInput({
  value,
  onRename,
  onRemove,
}: {
  value: string
  onRename: (next: string) => void
  onRemove: () => void
}) {
  const [draft, setDraft] = useState(value)
  const commit = () => {
    const next = draft.trim()
    if (next && next !== value) onRename(next)
    // If the name was taken nothing changed, and this puts the old one back.
    setDraft(value)
  }
  return (
    <span className="relative">
      <Input
        aria-label={`Giá trị ${value}`}
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          commit()
        }}
        className="w-32 pr-8 pointer-coarse:pr-11"
      />
      <UiButton
        data-variant="ghost"
        aria-label={`Bỏ ${value}`}
        onClick={onRemove}
        className="absolute top-1/2 right-1 size-6 -translate-y-1/2 pointer-coarse:right-0 pointer-coarse:size-11"
      >
        <CloseIcon className="size-3.5" />
      </UiButton>
    </span>
  )
}

function NewOption({ options, change }: { options: OptionState['options']; change: Change }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [values, setValues] = useState('')
  const list = [...new Set(values.split(',').map((value) => value.trim()))].filter(Boolean)
  const taken = options.some((option) => option.name === name.trim())
  const ready = name.trim() !== '' && list.length > 0 && !taken

  const add = () => {
    if (!ready) return
    change((state) => addOption(state, name.trim(), list))
    setOpen(false)
    setName('')
    setValues('')
  }

  if (!open) {
    return (
      <Button size="sm" className="justify-self-start" onClick={() => setOpen(true)}>
        <PlusIcon />
        Thêm phân loại
      </Button>
    )
  }
  return (
    // Enter adds the option instead of submitting the product.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys come from its inputs
    <div
      role="group"
      aria-label="Phân loại mới"
      className="flex flex-wrap items-end gap-3"
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        add()
      }}
    >
      <TextField
        label="Tên"
        placeholder="Kích cỡ"
        autoComplete="off"
        error={taken ? 'Đã có phân loại tên này.' : undefined}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <TextField
        label="Các giá trị, cách nhau bằng dấu phẩy"
        placeholder="S, M, L"
        autoComplete="off"
        className="min-w-48 flex-1"
        value={values}
        onChange={(event) => setValues(event.target.value)}
      />
      <Button onClick={add} disabled={!ready}>
        Thêm
      </Button>
      <Button variant="ghost" onClick={() => setOpen(false)}>
        Hủy
      </Button>
    </div>
  )
}
