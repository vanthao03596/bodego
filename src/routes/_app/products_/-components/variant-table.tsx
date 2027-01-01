import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { memo, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useWatch } from 'react-hook-form'
import type { Control, FieldErrors, UseFormRegister } from 'react-hook-form'

import { AreaLink, ButtonLink } from '../../../../components/links'
import { Button } from '../../../../components/button'
import { SelectField } from '../../../../components/form-fields'
import { ChevronRightIcon, CloseIcon, PlusIcon } from '../../../../components/icons'
import { Input } from '../../../../components/input'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../../../components/menu'
import { FormNumberInput, NumberInput } from '../../../../components/number-input'
import { useColorOf } from '../../../../features/colors/api'
import type { Paint } from '../../../../features/colors/api'
import { Swatch } from '../../../../features/colors/swatch'
import { counted, formatCount } from '../../../../lib/format'
import { moneyText, parseMoney } from '../../../../lib/money'
import { useCan } from '../../../../lib/auth/auth'
import { cn } from '../../../../lib/utils'
import { useLatest } from '../../../../lib/use-latest'
import {
  keyOf,
  missingCombinations,
  removeVariants,
  restoreVariants,
} from '../../../../features/products/variants'
import type { Options } from '../../../../features/products/variants'
import type {
  Product,
  ProductForm,
  ProductImage,
  ProductInput,
  VariantForm,
} from '../../../../features/products/model'
import type { ChangeVariants } from './option-editor'
import { VariantDetailsDialog } from './variant-details-dialog'
import type { VariantChanges } from './variant-details-dialog'
import { sharedImages, VariantImageButton, VariantImageDialog } from './variant-image'
import { VariantSheetDialog } from './variant-sheet-dialog'
import { m } from '../../../../lib/text'

/** With more than this, the groups start closed. */
const MANY = 30
/** A menu longer than this is no help. */
const MENU_LIMIT = 50
const NO_GROUPS = 'none'

const nameOf = (optionValues: ReadonlyArray<string>) => optionValues.join(' / ')

type VariantField = VariantForm & { key: string }
export type FormControl = Control<ProductForm, unknown, ProductInput>
interface FormParts {
  control: FormControl
  register: UseFormRegister<ProductForm>
  errors: FieldErrors<ProductForm>['variants']
}

interface VariantTableProps extends FormParts {
  options: Options
  /** The variants as React Hook Form keeps them: the texts in them can be old. */
  fields: ReadonlyArray<VariantField>
  getVariants: () => ReadonlyArray<VariantForm>
  /** The product as it was saved. */
  product?: Product
  canEdit: boolean
  change: ChangeVariants
  onFill: (indexes: ReadonlyArray<number>, changes: VariantChanges) => void
  images: ReadonlyArray<ProductImage>
  getImages: () => ReadonlyArray<ProductImage>
  /** Adds an image to the product. */
  onImage: (image: ProductImage) => void
  onUploading: (uploading: boolean) => void
}

/** The variants of a product with options, in groups, to edit one by one or several at once. */
export function VariantTable({
  options,
  fields,
  getVariants,
  product,
  canEdit,
  change,
  onFill,
  images,
  getImages,
  onImage,
  onUploading,
  ...form
}: VariantTableProps) {
  const canSeeCosts = useCan('costs.view')
  const [groupBy, setGroupBy] = useState('0')
  const [startsOpen] = useState(!canEdit || fields.length <= MANY)
  /** The groups that someone opened or closed. */
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  /** The variants in an open dialog, like `selected`: someone else can remove one meanwhile. */
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set())
  const [picturing, setPicturing] = useState<ReadonlySet<string>>(new Set())
  const [quick, setQuick] = useState(false)
  const table = useRef<HTMLTableElement>(null)

  // Groups of one option would have one variant each.
  const grouped = options.length > 1 && options[Number(groupBy)] ? Number(groupBy) : null
  const all = fields.map((_, index) => index)
  const colorOf = useColorOf()
  const colored = options.findIndex(({ display }) => display === 'color')
  const groups =
    grouped === null
      ? [{ value: null, indexes: all }]
      : options[grouped].values
          .map((value) => ({
            value,
            indexes: all.filter((index) => fields[index].optionValues[grouped] === value),
          }))
          .filter(({ indexes }) => indexes.length > 0)

  // By their values: they can be renamed or removed while they're selected.
  const keysOf = (indexes: ReadonlyArray<number>) =>
    new Set(indexes.map((index) => keyOf(fields[index].optionValues)))
  const indexesOf = (keys: ReadonlySet<string>) =>
    keys.size === 0 ? [] : all.filter((index) => keys.has(keyOf(fields[index].optionValues)))
  const chosen = indexesOf(selected)
  const edited = indexesOf(editing)
  const pictured = indexesOf(picturing)
  const select = (indexes: ReadonlyArray<number>, checked: boolean) => {
    const next = keysOf(chosen)
    for (const index of indexes) {
      const key = keyOf(fields[index].optionValues)
      if (checked) next.add(key)
      else next.delete(key)
    }
    setSelected(next)
  }

  const remove = (indexes: ReadonlyArray<number>) => {
    const keys = keysOf(indexes)
    const buttons = () => [
      ...(table.current?.querySelectorAll<HTMLElement>('[data-remove-variant]') ?? []),
    ]
    const place = buttons().findIndex((button) => button === document.activeElement)
    change((state) => removeVariants(state, ({ optionValues }) => keys.has(keyOf(optionValues))))
    // The focused button is gone: go on from the one that took its place.
    requestAnimationFrame(() => {
      const left = buttons()
      left[Math.min(Math.max(place, 0), left.length - 1)]?.focus()
    })
  }

  // The same on every render, for the rows in `memo`.
  const on = useLatest({
    picture: (index: number) => setPicturing(keysOf([index])),
    select: (index: number, checked: boolean) => select([index], checked),
    edit: (index: number) => setEditing(keysOf([index])),
    remove: (index: number) => remove([index]),
  })
  const savedById = new Map(product?.variants.map((variant) => [variant.id, variant]))
  const rowsOf = (indexes: ReadonlyArray<number>) =>
    indexes.map((index) => (
      <VariantRow
        key={fields[index].key}
        control={form.control}
        register={form.register}
        priceError={form.errors?.[index]?.price?.message}
        compareAtPriceError={form.errors?.[index]?.compareAtPrice?.message}
        unitCostError={form.errors?.[index]?.unitCost?.message}
        skuError={form.errors?.[index]?.sku?.message}
        initialStockError={form.errors?.[index]?.initialStock?.message}
        index={index}
        variant={fields[index]}
        label={nameOf(fields[index].optionValues.filter((_, option) => option !== grouped))}
        color={
          colored === -1 || colored === grouped
            ? null
            : colorOf(fields[index].optionValues[colored])
        }
        saved={savedById.get(fields[index].id)}
        isNew={product === undefined}
        nested={grouped !== null}
        images={images}
        selected={selected.has(keyOf(fields[index].optionValues))}
        on={on}
      />
    ))

  return (
    <>
      <div className="flex min-h-control flex-wrap items-center gap-2">
        {chosen.length > 0 ? (
          <>
            <span role="status" className="mr-1 text-sm font-medium">
              {m.products_variants_selected({ count: counted(chosen.length) })}
            </span>
            <Button onClick={() => setEditing(keysOf(chosen))}>{m.products_edit_selected()}</Button>
            <Button onClick={() => setPicturing(keysOf(chosen))}>
              {m.products_choose_image()}
            </Button>
            <Button onClick={() => remove(chosen)}>{m.products_remove_selected()}</Button>
            <Button variant="ghost" onClick={() => setSelected(new Set())}>
              {m.products_clear_selection()}
            </Button>
          </>
        ) : (
          <>
            {options.length > 1 && (
              <SelectField
                label={m.products_group_by()}
                className="w-auto flex-row items-center gap-2 whitespace-nowrap"
                options={[
                  ...options.map(({ name }, index) => ({ value: String(index), label: name })),
                  { value: NO_GROUPS, label: m.products_dont_group() },
                ]}
                value={grouped === null ? NO_GROUPS : groupBy}
                onValueChange={setGroupBy}
              />
            )}
            <Button className="max-md:hidden" onClick={() => setQuick(true)}>
              {m.quick_entry()}
            </Button>
            <Button className="md:hidden" onClick={() => select(all, true)}>
              {m.select_all()}
            </Button>
          </>
        )}
      </div>

      <div className="relative -mx-card overflow-x-auto px-card">
        <table ref={table} className="stacked-table w-full text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-8 pb-1.5 pl-2">
                <SelectBox
                  label={m.products_select_all_variants()}
                  total={fields.length}
                  chosen={chosen.length}
                  onSelect={(checked) => select(all, checked)}
                />
              </th>
              <th scope="col">
                <span className="sr-only">{m.image()}</span>
              </th>
              <Heading>{m.variant()}</Heading>
              <Heading>{m.price()}</Heading>
              <Heading>{m.compare_at_price()}</Heading>
              {canSeeCosts && <Heading>{m.cost()}</Heading>}
              <Heading>SKU</Heading>
              <Heading className="text-right">{product ? m.available() : m.stock()}</Heading>
              <th scope="col">
                <span className="sr-only">{m.actions()}</span>
              </th>
            </tr>
          </thead>
          {groups.map(({ value, indexes }) => {
            if (value === null) return <tbody key="all">{rowsOf(indexes)}</tbody>
            // What has to be corrected can't stay hidden.
            const open =
              startsOpen !== toggled.has(value) ||
              indexes.some((index) => form.errors?.[index] !== undefined)
            return (
              <VariantGroup
                key={value}
                control={form.control}
                name={value}
                color={grouped === colored ? colorOf(value) : null}
                indexes={indexes}
                available={availableIn(product, indexes, fields)}
                open={open}
                onToggle={() => {
                  const next = new Set(toggled)
                  if (!next.delete(value)) next.add(value)
                  setToggled(next)
                }}
                chosen={indexes.filter((index) => chosen.includes(index)).length}
                onSelect={(checked) => select(indexes, checked)}
                onPrice={(price) => onFill(indexes, { price })}
                onEdit={() => setEditing(keysOf(indexes))}
                images={images}
                onPicture={() => setPicturing(keysOf(indexes))}
              >
                {open && rowsOf(indexes)}
              </VariantGroup>
            )
          })}
        </table>
      </div>

      {quick && (
        <VariantSheetDialog
          variants={getVariants()}
          onApply={(index, changes) => onFill([index], changes)}
          onClose={() => setQuick(false)}
        />
      )}
      {pictured.length > 0 && (
        <VariantImageDialog
          title={
            pictured.length === 1
              ? m.products_image_of_name({ name: nameOf(fields[pictured[0]].optionValues) })
              : m.products_image_for_variants({ count: counted(pictured.length) })
          }
          control={form.control}
          images={images}
          indexes={pictured}
          // From the form, not from this render: uploads finish later.
          onPick={(change) => {
            const lists = pictured.map((index) => getVariants()[index].imageIds)
            onFill(pictured, { imageIds: change(sharedImages(getImages(), lists) ?? []) })
          }}
          onImage={onImage}
          onUploading={onUploading}
          onClose={() => setPicturing(new Set())}
        />
      )}
      {edited.length > 0 && (
        <VariantDetailsDialog
          variants={edited.map((index) => getVariants()[index])}
          onApply={(changes) => onFill(edited, changes)}
          onClose={() => setEditing(new Set())}
        />
      )}
    </>
  )
}

/** The stock of the saved ones among these, or null when there's none to count. */
function availableIn(
  product: Product | undefined,
  indexes: ReadonlyArray<number>,
  fields: ReadonlyArray<VariantField>,
) {
  const ids = new Set(indexes.map((index) => fields[index].id))
  const counted = product?.variants.filter(({ id, tracked }) => tracked && ids.has(id)) ?? []
  return counted.length === 0 ? null : counted.reduce((sum, { available }) => sum + available, 0)
}

function SelectBox({
  label,
  total,
  chosen,
  onSelect,
}: {
  label: string
  total: number
  chosen: number
  onSelect: (checked: boolean) => void
}) {
  return (
    <Checkbox
      aria-label={label}
      checked={chosen === 0 ? false : chosen === total ? true : 'indeterminate'}
      onCheckedChange={(checked) => onSelect(checked === true)}
      className="align-middle"
    >
      <CheckboxIndicator />
    </Checkbox>
  )
}

function Heading({ className, children }: { className?: string; children: string }) {
  return (
    <th scope="col" className={cn('px-2 pb-1.5 font-medium whitespace-nowrap', className)}>
      {children}
    </th>
  )
}

interface VariantGroupProps {
  control: FormControl
  name: string
  color: Paint | null
  indexes: ReadonlyArray<number>
  available: number | null
  open: boolean
  onToggle: () => void
  chosen: number
  onSelect: (checked: boolean) => void
  onPrice: (price: string) => void
  onEdit: () => void
  images: ReadonlyArray<ProductImage>
  onPicture: () => void
  children: React.ReactNode
}

function VariantGroup({
  control,
  name,
  color,
  indexes,
  available,
  open,
  onToggle,
  chosen,
  onSelect,
  onPrice,
  onEdit,
  images,
  onPicture,
  children,
}: VariantGroupProps) {
  const id = useId()
  const canSeeCosts = useCan('costs.view')
  return (
    <tbody id={id}>
      <tr data-group className="border-y border-border bg-muted">
        <td data-select className="py-1.5 pl-2">
          <SelectBox
            label={m.products_select_group({ name })}
            total={indexes.length}
            chosen={chosen}
            onSelect={onSelect}
          />
        </td>
        <td data-heading={m.products_image_of_whole_group()} className="py-1.5 pl-2">
          <VariantImageButton
            control={control}
            images={images}
            indexes={indexes}
            label={m.products_image_of_group({ name })}
            onClick={onPicture}
          />
        </td>
        <th scope="rowgroup" className="py-1.5 pr-2 text-left font-medium">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={id}
            onClick={onToggle}
            className="max-w-full px-1.5"
          >
            <ChevronRightIcon
              className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')}
            />
            {color && <Swatch color={color} />}
            <span className="truncate">{name}</span>{' '}
            <span className="font-normal text-muted-foreground">{formatCount(indexes.length)}</span>
          </Button>
        </th>
        <td data-heading={m.products_price_of_whole_group()} className="px-2 py-1.5">
          <GroupPrice control={control} name={name} indexes={indexes} onPrice={onPrice} />
        </td>
        <td
          data-heading={m.available()}
          colSpan={canSeeCosts ? 4 : 3}
          className="px-2 py-1.5 text-right tabular-nums"
        >
          {available === null ? '' : formatCount(available)}
        </td>
        <td data-corner className="py-1.5 text-left">
          <Button
            variant="ghost"
            size="sm"
            aria-label={m.products_edit_group({ name })}
            onClick={onEdit}
          >
            {m.edit_group()}
          </Button>
        </td>
      </tr>
      {children}
    </tbody>
  )
}

/** Sets the price of a whole group once it's left, so typing one never clears the others. */
function GroupPrice({
  control,
  name,
  indexes,
  onPrice,
}: Pick<VariantGroupProps, 'control' | 'name' | 'indexes' | 'onPrice'>) {
  const variants = useWatch({ control, name: 'variants' })
  const [draft, setDraft] = useState<string | null>(null)
  const prices = indexes.map((index) => variants[index]?.price ?? '')
  const same = prices.every((price) => price === prices[0])
  const amounts = prices.map(parseMoney).filter((amount) => !Number.isNaN(amount))
  return (
    <NumberInput
      aria-label={m.products_price_of_whole_group_name({ name })}
      kind="money"
      enterSubmits={false}
      placeholder={
        amounts.length > 1
          ? `${moneyText(Math.min(...amounts))} – ${moneyText(Math.max(...amounts))}`
          : undefined
      }
      value={draft ?? (same ? prices[0] : '')}
      onValueChange={setDraft}
      onValueCommit={(price) => {
        if (price !== '') onPrice(price)
        setDraft(null)
      }}
      className="w-full min-w-24"
    />
  )
}

/** On its own, so that a key in one box doesn't render the rows of all the others. */
const VariantRow = memo(function VariantRow({
  control,
  register,
  priceError,
  compareAtPriceError,
  unitCostError,
  skuError,
  initialStockError,
  index,
  variant,
  label,
  color,
  saved,
  isNew,
  nested,
  images,
  selected,
  on,
}: Omit<FormParts, 'errors'> & {
  // Only the texts: React Hook Form changes the errors of a row in place, which `memo` can't see.
  priceError?: string
  compareAtPriceError?: string
  unitCostError?: string
  skuError?: string
  initialStockError?: string
  index: number
  variant: VariantField
  /** What it's called inside its group. */
  label: string
  color: Paint | null
  saved?: Product['variants'][number]
  /** The whole product is, so every variant has its first stock to fill in. */
  isNew: boolean
  /** It's below the row of its group. */
  nested: boolean
  images: ReadonlyArray<ProductImage>
  selected: boolean
  on: {
    picture: (index: number) => void
    select: (index: number, checked: boolean) => void
    edit: (index: number) => void
    remove: (index: number) => void
  }
}) {
  const canStock = useCan('inventory.adjust')
  const canSeeCosts = useCan('costs.view')
  const name = nameOf(variant.optionValues)
  return (
    <tr
      data-nested={nested || undefined}
      className={cn('align-top', selected && 'bg-primary-subtle')}
    >
      <td data-select className="py-3 pl-2">
        <SelectBox
          label={m.select_name({ name })}
          total={1}
          chosen={selected ? 1 : 0}
          onSelect={(checked) => on.select(index, checked)}
        />
      </td>
      <td data-heading={m.image()} className={cn('py-1.5', nested ? 'pl-6' : 'pl-2')}>
        <VariantImageButton
          control={control}
          images={images}
          indexes={[index]}
          label={m.products_image_name({ name })}
          onClick={() => on.picture(index)}
        />
      </td>
      <th scope="row" className={cn('pt-3 pr-2 pb-1.5 font-medium', nested ? 'pl-7' : 'pl-2')}>
        {color && <Swatch color={color} className="mr-1.5 size-3.5 align-[-0.125em]" />}
        {label}
        <Facts control={control} index={index} />
      </th>
      <NumberCell
        heading={m.price()}
        label={m.products_price_name({ name })}
        error={priceError}
        control={control}
        name={`variants.${index}.price`}
        kind="money"
      />
      <NumberCell
        heading={m.compare_at_price()}
        label={m.products_compare_at_price({ name })}
        error={compareAtPriceError}
        control={control}
        name={`variants.${index}.compareAtPrice`}
        kind="money"
      />
      {canSeeCosts && (
        <NumberCell
          heading={m.cost()}
          label={m.products_cost_name({ name })}
          error={unitCostError}
          control={control}
          name={`variants.${index}.unitCost`}
          kind="money"
        />
      )}
      <CellBox heading="SKU" error={skuError}>
        <Input
          aria-label={`SKU, ${name}`}
          invalid={skuError !== undefined}
          autoComplete="off"
          className="w-full min-w-18"
          {...register(`variants.${index}.sku`)}
        />
      </CellBox>
      {saved ? (
        <td data-heading={m.available()} className="px-2 py-3 text-right tabular-nums">
          <Available variant={saved} />
        </td>
      ) : !canStock ? (
        <td data-heading={m.stock()} className="px-2 py-3 text-right tabular-nums">
          0
        </td>
      ) : (
        <NumberCell
          heading={m.stock()}
          label={m.products_stock_name({ name })}
          placeholder={isNew ? undefined : m.stock()}
          error={initialStockError}
          control={control}
          name={`variants.${index}.initialStock`}
        />
      )}
      <td data-corner className="py-2">
        <div className="flex items-center justify-end">
          <Button
            variant="ghost"
            size="sm"
            aria-label={m.products_details_of({ name })}
            onClick={() => on.edit(index)}
          >
            {m.details()}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-remove-variant
            aria-label={m.remove_name({ name })}
            onClick={() => on.remove(index)}
          >
            <CloseIcon />
          </Button>
        </div>
      </td>
    </tr>
  )
})

/** Units in stock, with a link to where they change. */
export function Available({ variant }: { variant: Product['variants'][number] }) {
  if (!variant.tracked) {
    return <span className="text-muted-foreground">{m.products_not_tracked()}</span>
  }
  return (
    <AreaLink
      needs="inventory.view"
      to="/inventory/$itemId"
      params={{ itemId: variant.inventoryItemId }}
    >
      {formatCount(variant.available)}
    </AreaLink>
  )
}

/** What's behind "Chi tiết", as far as it isn't the usual. */
function Facts({ control, index }: { control: FormControl; index: number }) {
  const [weight, tracked, oversell, requiresShipping, taxable] = useWatch({
    control,
    name: [
      `variants.${index}.weightG`,
      `variants.${index}.tracked`,
      `variants.${index}.oversell`,
      `variants.${index}.requiresShipping`,
      `variants.${index}.taxable`,
    ],
  })
  const facts = [
    Number(weight) > 0 && `${formatCount(Number(weight))} g`,
    !tracked && m.products_stock_not_tracked(),
    tracked && oversell && m.products_sold_when_out_of_stock(),
    !requiresShipping && m.no_shipping_needed(),
    !taxable && m.no_tax(),
  ].filter(Boolean)
  return <span className="block text-xs font-normal text-muted-foreground">{facts.join(', ')}</span>
}

interface CellProps {
  /** Of the column, which a phone shows in every cell. */
  heading: string
  label: string
  error?: string
}

function CellBox({ heading, error, children }: Omit<CellProps, 'label'> & { children: ReactNode }) {
  return (
    <td data-heading={heading} className="px-2 py-1.5">
      {children}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </td>
  )
}

function NumberCell({
  heading,
  label,
  error,
  ...props
}: CellProps & {
  control: FormControl
  name: `variants.${number}.${'price' | 'compareAtPrice' | 'unitCost' | 'initialStock'}`
  kind?: 'money'
  placeholder?: string
}) {
  return (
    <CellBox heading={heading} error={error}>
      <FormNumberInput
        aria-label={label}
        invalid={error !== undefined}
        className="w-full min-w-18"
        {...props}
      />
    </CellBox>
  )
}

/** What saving would delete, and the combinations that can be added again. */
export function RemovedVariants({
  options,
  fields,
  product,
  canEdit,
  change,
}: Pick<VariantTableProps, 'options' | 'fields' | 'product' | 'change'> & { canEdit: boolean }) {
  const canDelete = useCan('products.delete')
  if (!canEdit) return null
  const kept = new Set(fields.map(({ id }) => id))
  const lost = product?.variants.filter(({ id }) => !kept.has(id)) ?? []
  const units = lost.reduce((sum, { tracked, available }) => sum + (tracked ? available : 0), 0)
  const missing = missingCombinations({ options, variants: fields })
  const restore = (combinations: ReadonlyArray<Array<string>>) =>
    change((state) => restoreVariants(state, combinations))

  if (lost.length === 0 && missing.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <p role="status" className="text-muted-foreground">
        {lost.length > 0 && (
          <span className="font-medium text-warning">
            {m.products_saving_deletes_variants({ count: counted(lost.length) })}
            {units > 0 && m.products_with_still_in_stock({ count: counted(units) })}.
            {units > 0 && !canDelete && ` ${m.products_your_role_cant_delete_variants()}`}{' '}
          </span>
        )}
        {missing.length > 0 &&
          m.products_combinations_arent_sold({ count: counted(missing.length) })}
      </p>
      {missing.length > 0 && (
        <Menu>
          <MenuTrigger>
            <PlusIcon />
            {m.products_add_again()}
          </MenuTrigger>
          <MenuContent>
            {missing.length > 1 && (
              <>
                <MenuItem value="all" onSelect={() => restore(missing)}>
                  {m.products_all_combinations({ count: counted(missing.length) })}
                </MenuItem>
                <MenuSeparator />
              </>
            )}
            {missing.slice(0, MENU_LIMIT).map((optionValues) => (
              <MenuItem
                key={keyOf(optionValues)}
                value={keyOf(optionValues)}
                onSelect={() => restore([optionValues])}
              >
                {nameOf(optionValues)}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
    </div>
  )
}

/**
 * Orders don't touch the stock of a variant that isn't tracked. Turned on again, it shows the number
 * from before, which looks right but isn't: someone has to count.
 */
export function ResumedTracking({ control, product }: { control: FormControl; product: Product }) {
  const canCount = useCan('inventory.adjust')
  const variants = useWatch({ control, name: 'variants' })
  // Everything that was off while this page was open, so the reminder is still there after saving.
  const [wasOff, setWasOff] = useState<ReadonlyArray<number>>([])
  const off = product.variants.filter(({ id, tracked }) => !tracked && !wasOff.includes(id))
  if (off.length > 0) setWasOff([...wasOff, ...off.map(({ id }) => id)])

  const on = new Set(variants.filter(({ tracked }) => tracked).map(({ id }) => id))
  const resumed = product.variants.filter(({ id }) => wasOff.includes(id) && on.has(id))
  if (resumed.length === 0) return null
  const saved = resumed.every(({ tracked }) => tracked)
  const units = resumed.reduce((sum, { available }) => sum + available, 0)
  const count = counted(units)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <p role="status" className="min-w-0 flex-1 basis-64 font-medium text-warning">
        {resumed.length > 1 && `${m.products_variants({ count: counted(resumed.length) })} `}
        {saved
          ? m.products_available_not_counting_what({ count })
          : m.products_stock_on_record({ count })}{' '}
        {saved ? m.products_count_stock_to_get_right() : m.products_count_stock_after_saving()}
      </p>
      {saved && canCount && (
        <ButtonLink to="/inventory/count" search={{ q: product.title.slice(0, 100) }}>
          {m.stock_count()}
        </ButtonLink>
      )}
    </div>
  )
}
