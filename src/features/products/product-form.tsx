import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../components/button'
import { ChoiceField, SelectField, TextField } from '../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../components/icons'
import { FormFooter, FormSection } from '../../components/record'
import { RichTextField } from '../../components/rich-text-field'
import { inputStyles } from '../../components/styles'
import { useCanEdit } from '../../lib/auth/auth'
import { formatCount } from '../../lib/format'
import { useZodForm } from '../../lib/use-zod-form'
import { cn } from '../../lib/utils'
import { allCategoriesQuery } from '../categories/api'
import { allChannelsQuery } from '../channels/api'
import { ChannelField } from './channel-field'
import { ImageField } from './image-field'
import { productFormSchema, productStatusLabels, productStatuses, toHandle } from './model'
import type { Product, ProductForm as Values, ProductInput } from './model'
import {
  addOption,
  addValue,
  removeOption,
  removeValue,
  renameOption,
  renameValue,
} from './variants'
import type { OptionState } from './variants'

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

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-6">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <FormSection title="Product">
            <TextField
              label="Title"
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
              label="Handle"
              autoComplete="off"
              hint="The last part of the product's web address."
              error={errors.handle?.message}
              {...register('handle')}
            />
            <Controller
              control={control}
              name="description"
              render={({ field, fieldState }) => (
                <RichTextField
                  label="Description"
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={saving || !canEdit}
                  error={fieldState.error?.message}
                />
              )}
            />
          </FormSection>
          <FormSection title="Visibility">
            <Controller
              control={control}
              name="status"
              render={({ field: { onChange, ...field } }) => (
                <ChoiceField
                  label="Status"
                  options={productStatuses}
                  labels={productStatusLabels}
                  hint="Only active products can be sold."
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <Controller
              control={control}
              name="categoryId"
              render={({ field: { onChange, value, ...field } }) => (
                <SelectField
                  label="Category"
                  value={value ?? ''}
                  onChange={(event) => onChange(Number(event.target.value) || null)}
                  {...field}
                >
                  <option value="">None</option>
                  {categories.items.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </SelectField>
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

        <FormSection title="Images" description="The first one is shown in lists.">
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
          title="Options"
          description="What the customer chooses, such as size or color. Each combination is a variant."
        >
          {options.map((option, index) => (
            <OptionRow key={index} option={option} index={index} change={change} />
          ))}
          {errors.options && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errors.options.message ?? 'Every option needs a name and values.'}
            </p>
          )}
          {options.length < 3 && <NewOption options={options} change={change} />}
        </FormSection>

        <FormSection title={options.length === 0 ? 'Price and stock' : 'Variants'}>
          {(errors.variants?.root?.message ?? errors.variants?.message) && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {errors.variants?.root?.message ?? errors.variants?.message}
            </p>
          )}
          <div className="relative -mx-5 overflow-x-auto px-5">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-gray-600 dark:text-gray-400">
                <tr>
                  {options.length > 0 && <Heading>Variant</Heading>}
                  <Heading>Price</Heading>
                  <Heading>Compare at</Heading>
                  <Heading>Cost</Heading>
                  <Heading>SKU</Heading>
                  <Heading>Weight (g)</Heading>
                  <Heading center>Track stock</Heading>
                  <Heading center>Sell at zero</Heading>
                  <Heading center>Ships</Heading>
                  <Heading center>Taxed</Heading>
                  <Heading>{product ? 'Available' : 'In stock'}</Heading>
                  {options.length > 0 && (
                    <th scope="col">
                      <span className="sr-only">Remove</span>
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
                        label={of('Price')}
                        inputMode="numeric"
                        error={rowErrors?.price?.message}
                        {...register(`variants.${index}.price`)}
                      />
                      <Cell
                        label={of('Compare at')}
                        inputMode="numeric"
                        error={rowErrors?.compareAtPrice?.message}
                        {...register(`variants.${index}.compareAtPrice`)}
                      />
                      <Cell
                        label={of('Cost')}
                        inputMode="numeric"
                        error={rowErrors?.unitCost?.message}
                        {...register(`variants.${index}.unitCost`)}
                      />
                      <Cell
                        label={of('SKU')}
                        error={rowErrors?.sku?.message}
                        {...register(`variants.${index}.sku`)}
                      />
                      <Cell
                        label={of('Weight in grams')}
                        inputMode="numeric"
                        narrow
                        error={rowErrors?.weightG?.message}
                        {...register(`variants.${index}.weightG`)}
                      />
                      {(
                        [
                          ['tracked', 'Track stock'],
                          ['oversell', 'Sell at zero'],
                          ['requiresShipping', 'Ships'],
                          ['taxable', 'Taxed'],
                        ] as const
                      ).map(([field, label]) => (
                        <td key={field} className="px-2 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={of(label)}
                            className="size-4 accent-blue-600"
                            {...register(`variants.${index}.${field}`)}
                          />
                        </td>
                      ))}
                      {saved ? (
                        <td className="px-2 py-2.5 text-right tabular-nums">
                          {saved.tracked ? (
                            <Link
                              to="/inventory/$itemId"
                              params={{ itemId: saved.inventoryItemId }}
                              className="text-blue-600 hover:underline dark:text-blue-400"
                            >
                              {formatCount(saved.available)}
                            </Link>
                          ) : (
                            <span className="text-gray-500 dark:text-gray-400">Not tracked</span>
                          )}
                        </td>
                      ) : (
                        <Cell
                          label={of('In stock')}
                          inputMode="numeric"
                          narrow
                          error={rowErrors?.initialStock?.message}
                          {...register(`variants.${index}.initialStock`)}
                        />
                      )}
                      {options.length > 0 && (
                        <td className="py-1.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${name}`}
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
          title="Details"
          description="Facts such as material or brand. Collections can select products by them."
        >
          {attributes.fields.map((field, index) => (
            <div key={field.id} className="flex items-end gap-3">
              <TextField
                label="Name"
                autoComplete="off"
                className="min-w-0 flex-1"
                {...register(`attributes.${index}.name`)}
              />
              <TextField
                label="Value"
                autoComplete="off"
                className="min-w-0 flex-1"
                {...register(`attributes.${index}.value`)}
              />
              <Button
                variant="ghost"
                aria-label="Remove this detail"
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
            Add detail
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
  label,
  error,
  narrow = false,
  ...props
}: React.ComponentPropsWithRef<'input'> & { label: string; error?: string; narrow?: boolean }) {
  return (
    <td className="px-2 py-1.5 first:pl-0">
      <input
        aria-label={label}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        className={cn(inputStyles, 'aria-invalid:border-red-500', narrow ? 'w-20' : 'w-28')}
        {...props}
      />
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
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
          label="Option"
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
          Remove option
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
        <input
          aria-label={`New value for ${option.name}`}
          placeholder="Add a value"
          autoComplete="off"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            add()
          }}
          className={cn(inputStyles, 'w-32')}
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
      <input
        aria-label={`Value ${value}`}
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          commit()
        }}
        className={cn(inputStyles, 'w-32 pr-8')}
      />
      <button
        type="button"
        aria-label={`Remove ${value}`}
        onClick={onRemove}
        className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
      >
        <CloseIcon className="size-3.5" />
      </button>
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
        Add option
      </Button>
    )
  }
  return (
    // Enter adds the option instead of submitting the product.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys come from its inputs
    <div
      role="group"
      aria-label="New option"
      className="flex flex-wrap items-end gap-3"
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        add()
      }}
    >
      <TextField
        label="Name"
        placeholder="Size"
        autoComplete="off"
        error={taken ? 'There is an option with this name.' : undefined}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <TextField
        label="Values, separated by commas"
        placeholder="S, M, L"
        autoComplete="off"
        className="min-w-48 flex-1"
        value={values}
        onChange={(event) => setValues(event.target.value)}
      />
      <Button onClick={add} disabled={!ready}>
        Add
      </Button>
      <Button variant="ghost" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  )
}
