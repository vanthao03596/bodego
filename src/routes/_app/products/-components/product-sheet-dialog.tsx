import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog } from '../../../../components/form-dialog'
import {
  CheckboxField,
  CheckboxGroup,
  ChoiceField,
  RecordField,
} from '../../../../components/form-fields'
import { DownloadIcon } from '../../../../components/icons'
import { toast } from '../../../../components/toaster'
import { BusyLabel, Spinner } from '../../../../components/ui'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { allChannelsQuery } from '../../../../features/channels/api'
import { allLocationsQuery } from '../../../../features/inventory/api'
import { importProducts, previewImport } from '../../../../features/products/api'
import type { ImportResult, SheetColumn, SheetRow } from '../../../../features/products/api'
import { productStatusLabels } from '../../../../features/products/model'
import { useCan } from '../../../../lib/auth/auth'
import { download } from '../../../../lib/download'
import { counted, formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { IgnoredColumns, SheetError, SheetInput, SheetProblems, SheetTable } from './sheet-parts'
import { m } from '../../../../lib/text'

interface Opened {
  name: string
  rows: Array<SheetRow>
  ignored: Array<string>
  heading: (column: SheetColumn) => string
}

/** Adds the products of an Excel file, after showing what is in it. */
export function ProductSheetDialog({
  onAdded,
  onClose,
}: {
  onAdded: () => void
  onClose: () => void
}) {
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const { data: channels } = useSuspenseQuery(allChannelsQuery)
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const canCost = useCan('costs.view')
  const canStock = useCan('inventory.adjust')
  const hidden: Array<SheetColumn> = [
    ...(canCost ? [] : ['unitCost' as const]),
    ...(canStock ? [] : ['stock' as const]),
  ]
  const [opened, setOpened] = useState<Opened | null>(null)
  // Stays while the next one is on its way.
  const [result, setResult] = useState<ImportResult | null>(null)
  const [added, setAdded] = useState(false)
  const [options, setOptions] = useState({
    status: 'draft' as 'draft' | 'active',
    channelIds: [] as Array<number>,
    locationId: locations.items.at(0)?.id,
    addCategories: false,
  })

  const make = useMutation({
    mutationFn: async () => {
      const { makeProductSheet } = await import('../../../../features/products/sheet')
      const names = categories.items.map(({ name }) => name)
      download(makeProductSheet(names, hidden), m.filename_new_products())
    },
  })
  const preview = useMutation(previewImport())
  const check = (rows: Array<SheetRow>, next: typeof options) => {
    setOptions(next)
    preview.mutate({ rows, ...next }, { onSuccess: setResult })
  }
  const open = useMutation({
    mutationFn: async (file: File) => {
      const [{ readXlsx }, { readProductSheet, columnHeading }, bytes] = await Promise.all([
        import('../../../../lib/read-xlsx'),
        import('../../../../features/products/sheet'),
        file.arrayBuffer(),
      ])
      const sheet = readProductSheet(readXlsx(new Uint8Array(bytes)), hidden)
      return { name: file.name, ...sheet, heading: columnHeading }
    },
  })
  const choose = (file: File) => {
    setOpened(null)
    setResult(null)
    preview.reset()
    save.reset()
    open.mutate(file, {
      onSuccess: (next) => {
        setOpened(next)
        check(next.rows, { ...options, addCategories: false })
      },
    })
  }
  const save = useMutation(importProducts())
  const submit = () => {
    if (!opened) return
    save.mutate(
      { rows: opened.rows, ...options },
      {
        onSuccess: ({ products, skipped }) => {
          toast.success(m.products_added_products({ count: counted(products) }))
          onAdded()
          if (skipped === 0) return onClose()
          // What's left to fix stays on screen.
          setAdded(true)
          check(opened.rows, options)
        },
      },
    )
  }
  const products = result?.products ?? 0
  const busy = open.isPending || preview.isPending

  return (
    <FormDialog
      title={m.products_import_products_from_excel()}
      submitLabel={
        products > 0 ? m.products_add_products({ count: counted(products) }) : m.add_products()
      }
      cancelLabel={added ? m.close() : undefined}
      wide="table"
      keepOnEscape={opened !== null}
      // One press adds many products.
      needsPerson
      pending={save.isPending}
      error={save.error}
      disabled={!opened || busy || preview.isError || products === 0}
      onSubmit={submit}
      onClose={onClose}
    >
      <section aria-labelledby="sheet-make" className="grid gap-3">
        <div>
          <h3 id="sheet-make" className="text-sm font-semibold">
            {m.products_1_download_template()}
          </h3>
          <p className="text-sm text-muted-foreground">{m.products_each_row_is_variant_such()}</p>
        </div>
        <Button
          className="justify-self-start"
          disabled={make.isPending}
          onClick={() => make.mutate()}
        >
          <DownloadIcon />
          <BusyLabel busy={make.isPending}>{m.products_download_template()}</BusyLabel>
        </Button>
        <SheetError error={make.error} />
      </section>

      <SheetInput name={opened?.name} error={open.error} onChoose={choose} />

      {opened && (
        <section aria-labelledby="sheet-check" className="grid gap-3">
          <h3 id="sheet-check" className="text-sm font-semibold">
            {m.products_3_check_before_adding()}
          </h3>
          {opened.ignored.length > 0 && (
            <IgnoredColumns>
              {m.products_ignores_columns_that_arent({ names: opened.ignored.join(', ') })}
            </IgnoredColumns>
          )}
          <SheetError error={preview.error} />
          {result ? (
            <div className="grid gap-3 text-sm" aria-busy={busy}>
              <Summary result={result} />
              <SheetProblems
                problems={result.problems.map(({ line, column, message }) => ({
                  line,
                  place: opened.heading(column),
                  message,
                }))}
                total={result.problemCount}
              />
              {result.newCategories.length > 0 && (
                <div className="grid gap-2 rounded-md bg-warning-subtle px-3 py-2">
                  <CheckboxField
                    label={m.products_create_new_categories({
                      count: counted(result.newCategories.length),
                    })}
                    hint={m.products_check_names_for_typos()}
                    checked={options.addCategories}
                    disabled={busy}
                    onCheckedChange={(addCategories) =>
                      check(opened.rows, { ...options, addCategories })
                    }
                  />
                  <p className="max-h-32 overflow-y-auto pl-6 font-medium break-words">
                    {result.newCategories.join('; ')}
                  </p>
                </div>
              )}
              {products > 0 && (
                <>
                  <div className="grid items-start gap-4 sm:grid-cols-3">
                    <ChoiceField
                      label={m.status()}
                      hint={m.products_customers_dont_see_drafts()}
                      options={['draft', 'active']}
                      labels={productStatusLabels}
                      value={options.status}
                      onValueChange={(status) => status && setOptions({ ...options, status })}
                    />
                    {result.stock > 0 && locations.items.length > 1 && (
                      <RecordField
                        label={m.products_add_stock_to()}
                        options={locations.items}
                        value={options.locationId}
                        onValueChange={(id) =>
                          setOptions({ ...options, locationId: id ?? undefined })
                        }
                      />
                    )}
                    <div className="grid gap-1.5">
                      <p className="text-[0.8125rem] font-medium">{m.sales_channels()}</p>
                      <CheckboxGroup
                        label={m.sales_channels()}
                        empty={m.products_no_channels_yet()}
                        options={channels.items}
                        value={options.channelIds}
                        onValueChange={(channelIds) => setOptions({ ...options, channelIds })}
                      />
                    </div>
                  </div>
                  <Products result={result} />
                </>
              )}
            </div>
          ) : (
            preview.isPending && <Spinner />
          )}
        </section>
      )}
    </FormDialog>
  )
}

/** How many of the names to list in a sentence. */
const NAMES = 5

function Summary({
  result: { products, variants, stock, existing, existingTitles, skipped },
}: {
  result: ImportResult
}) {
  const names = existingTitles.slice(0, NAMES).join(', ')
  const added = { products: counted(products), variants: counted(variants) }
  const summary =
    stock > 0
      ? m.products_adds_products_with_variants_and_stock({ ...added, stock: counted(stock) })
      : m.products_adds_products_with_variants(added)
  return (
    <div>
      <p role="status" className="font-medium">
        {products > 0 ? summary : m.products_there_are_no_products()}
        {skipped > 0 && ` ${m.products_skips_products_with_mistakes({ count: counted(skipped) })}`}
      </p>
      {existing > 0 && (
        <p className="break-words text-muted-foreground">
          {m.products_skips_products_shop_already_has({ count: counted(existing), names })}
          {existing > NAMES &&
            ` ${m.products_and_more_products({ count: counted(existing - NAMES) })}`}
          .
        </p>
      )}
    </div>
  )
}

const Products = ({ result: { items, products } }: { result: ImportResult }) => (
  <SheetTable
    label={m.products_to_add()}
    headings={[
      { text: m.product(), className: 'w-2/5' },
      { text: m.category() },
      { text: m.price(), className: 'text-right' },
      { text: m.variants(), className: 'w-24 text-right' },
      { text: m.stock(), className: 'w-24 text-right' },
    ]}
    shown={items.length}
    total={products}
    noun={m.noun_product}
    className="min-w-2xl"
  >
    {items.map((item) => (
      <tr key={item.line}>
        <td className="px-3 py-2">
          <span className="block font-medium">{item.title}</span>
          {item.options.map(({ name, values }) => (
            <span key={name} className="line-clamp-2 text-muted-foreground">
              {name}: {values.join(', ')}
            </span>
          ))}
        </td>
        <td className="px-3 py-2">
          {item.category || <span className="text-muted-foreground">{m.none()}</span>}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">
          {formatMoney(item.minPrice)}
          {item.maxPrice > item.minPrice && (
            <span className="block text-muted-foreground">
              {m.up_to({ price: formatMoney(item.maxPrice) })}
            </span>
          )}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{formatCount(item.variants)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{formatCount(item.stock)}</td>
      </tr>
    ))}
  </SheetTable>
)
