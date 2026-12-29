import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog } from '../../../../components/form-dialog'
import { CheckboxField, RecordField } from '../../../../components/form-fields'
import { DownloadIcon } from '../../../../components/icons'
import { ButtonLink } from '../../../../components/links'
import { toast } from '../../../../components/toaster'
import { BusyLabel, Spinner } from '../../../../components/ui'
import { allCategoriesQuery } from '../../../../features/categories/api'
import {
  allSpecsQuery,
  getSheetRows,
  previewSheet,
  saveSheet,
} from '../../../../features/specs/api'
import type { FilledSheet, SheetResult } from '../../../../features/specs/api'
import { useCan } from '../../../../lib/auth/auth'
import { download } from '../../../../lib/download'
import { counted, today } from '../../../../lib/format'
import { IgnoredColumns, SheetError, SheetInput, SheetProblems, SheetTable } from './sheet-parts'
import { m } from '../../../../lib/text'

interface Opened {
  name: string
  sheet: FilledSheet
  /** Columns that no spec is called after. */
  unknown: Array<string>
}

/** Fills in the specs of many products from an Excel file, which can be made here first. */
export function SpecSheetDialog({
  categoryId,
  onClose,
}: {
  /** The one the list shows. */
  categoryId: number | undefined
  onClose: () => void
}) {
  const canExport = useCan('export')
  const { data: specs } = useSuspenseQuery(allSpecsQuery)
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const [category, setCategory] = useState(categoryId ?? null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [options, setOptions] = useState({ addValues: false, clear: false })
  // Stays while the next one is on its way.
  const [result, setResult] = useState<SheetResult | null>(null)

  const make = useMutation({
    mutationFn: async () => {
      const { items } = await getSheetRows(category)
      const template = categories.items.find(({ id }) => id === category)?.groups ?? []
      const order = template.flatMap((group) => group.specs.map(({ id }) => id))
      // Without a template, or without a category, any of them can be filled in.
      const used = new Set([...order, ...items.flatMap((row) => row.specs.map(({ id }) => id))])
      const place = ({ id }: { id: number }) => (order.includes(id) ? order.indexOf(id) : Infinity)
      const columns = (
        order.length > 0 ? specs.items.filter(({ id }) => used.has(id)) : specs.items
      ).toSorted((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
      const { makeSheet } = await import('../../../../features/specs/sheet')
      download(makeSheet(items, columns), m.filename_specs({ date: today() }))
    },
  })
  const preview = useMutation(previewSheet())
  const check = (sheet: FilledSheet, next: typeof options) => {
    setOptions(next)
    preview.mutate({ ...sheet, ...next }, { onSuccess: setResult })
  }
  const open = useMutation({
    mutationFn: async (file: File) => {
      const [{ readXlsx }, { readSheet }, bytes] = await Promise.all([
        import('../../../../lib/read-xlsx'),
        import('../../../../features/specs/sheet'),
        file.arrayBuffer(),
      ])
      const cells = readXlsx(new Uint8Array(bytes))
      const { unknown, ...sheet } = readSheet(cells, specs.items)
      return { name: file.name, sheet, unknown }
    },
  })
  const choose = (file: File) => {
    setOpened(null)
    setResult(null)
    preview.reset()
    open.mutate(file, {
      onSuccess: (next) => {
        setOpened(next)
        check(next.sheet, { addValues: false, clear: false })
      },
    })
  }
  const save = useMutation(saveSheet())
  const products = result?.products ?? 0
  const busy = open.isPending || preview.isPending

  if (specs.items.length === 0) {
    return (
      <FormDialog
        title={m.products_import_specs_from_excel()}
        submitLabel={m.close()}
        pending={false}
        error={null}
        onSubmit={onClose}
        onClose={onClose}
      >
        <p className="text-sm">{m.products_shop_has_no_specs_yet()}</p>
        <ButtonLink to="/specs">{m.products_open_specs_page()}</ButtonLink>
      </FormDialog>
    )
  }
  return (
    <FormDialog
      title={m.products_import_specs_from_excel()}
      submitLabel={products > 0 ? m.products_save_products({ count: counted(products) }) : m.save()}
      wide="table"
      keepOnEscape={opened !== null}
      // One press changes many products.
      needsPerson
      pending={save.isPending}
      error={save.error}
      disabled={!opened || busy || preview.isError || products === 0}
      onSubmit={() =>
        opened &&
        save.mutate(
          { ...opened.sheet, ...options },
          {
            onSuccess: (saved) => {
              toast.success(
                m.products_updated_specs_of_products({ count: counted(saved.products) }),
              )
              onClose()
            },
          },
        )
      }
      onClose={onClose}
    >
      <section aria-labelledby="sheet-make" className="grid gap-3">
        <div>
          <h3 id="sheet-make" className="text-sm font-semibold">
            {m.products_1_download_template()}
          </h3>
          <p className="text-sm text-muted-foreground">{m.products_each_row_is_product()}</p>
        </div>
        {canExport ? (
          <div className="flex flex-wrap items-end gap-3">
            <RecordField
              label={m.products_in_category()}
              emptyLabel={m.all_categories()}
              options={categories.items}
              value={category}
              onValueChange={setCategory}
              className="min-w-56"
            />
            <Button disabled={make.isPending} onClick={() => make.mutate()}>
              <DownloadIcon />
              <BusyLabel busy={make.isPending}>{m.products_download_template()}</BusyLabel>
            </Button>
          </div>
        ) : (
          <p className="text-sm">{m.products_your_role_cant_export_files()}</p>
        )}
        <SheetError error={make.error} />
      </section>

      <SheetInput name={opened?.name} error={open.error} onChoose={choose} />

      {opened && (
        <section aria-labelledby="sheet-check" className="grid gap-3">
          <h3 id="sheet-check" className="text-sm font-semibold">
            {m.products_3_check_before_saving()}
          </h3>
          {opened.unknown.length > 0 && (
            <IgnoredColumns>
              {m.products_ignores_columns_that_arent_in_list({ names: opened.unknown.join(', ') })}
            </IgnoredColumns>
          )}
          <SheetError error={preview.error} />
          {result ? (
            <Result
              result={result}
              options={options}
              onOptionsChange={(next) => check(opened.sheet, next)}
              busy={busy}
            />
          ) : (
            preview.isPending && <Spinner />
          )}
        </section>
      )}
    </FormDialog>
  )
}

/** What the file would change, and what's wrong with it. */
function Result({
  result: { products, cells, changes, skipped, problems, newValues },
  options,
  onOptionsChange,
  busy,
}: {
  result: SheetResult
  options: { addValues: boolean; clear: boolean }
  onOptionsChange: (options: { addValues: boolean; clear: boolean }) => void
  busy: boolean
}) {
  const added = newValues.reduce((sum, { names }) => sum + names.length, 0)
  return (
    <div className="grid gap-3 text-sm" aria-busy={busy}>
      <p role="status" className="font-medium">
        {products > 0
          ? m.products_changes_cells_of_products({
              count: counted(cells),
              products: counted(products),
            })
          : m.products_nothing_differs_from_specs()}
        {skipped > 0 && ` ${m.products_skips_mistakes({ count: counted(skipped) })}`}
      </p>
      {added > 0 && (
        <div className="grid gap-2 rounded-md bg-warning-subtle px-3 py-2">
          <CheckboxField
            label={m.products_add_new_values_to_list({ count: counted(added) })}
            hint={m.products_check_values_for_typos()}
            checked={options.addValues}
            disabled={busy}
            onCheckedChange={(addValues) => onOptionsChange({ ...options, addValues })}
          />
          <ul className="grid max-h-32 gap-1 overflow-y-auto pl-6 break-words">
            {newValues.map(({ spec, names }) => (
              <li key={spec}>
                {spec}: <span className="font-medium">{names.join('; ')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <CheckboxField
        label={m.products_empty_cells_delete_spec()}
        hint={m.products_while_this_is_off_empty()}
        checked={options.clear}
        disabled={busy}
        onCheckedChange={(clear) => onOptionsChange({ ...options, clear })}
      />
      <SheetProblems
        problems={problems.map(({ line, spec, message }) => ({ line, place: spec, message }))}
        total={skipped}
      />
      {changes.length > 0 && (
        <SheetTable
          label={m.products_changes()}
          headings={[{ text: m.spec() }, { text: m.products_now() }, { text: m.products_after() }]}
          shown={changes.length}
          total={cells}
          noun={m.noun_mistake}
        >
          {changes.map(({ line, title, spec, from, to }) => (
            <tr key={`${line} ${spec}`}>
              <td className="px-3 py-2">
                <span className="block font-medium">{spec}</span>
                <span className="text-muted-foreground">{title}</span>
              </td>
              <td className="px-3 py-2 text-muted-foreground">
                <span className="line-clamp-3">{from || m.products_empty()}</span>
              </td>
              <td className="px-3 py-2 font-medium">
                <span className="line-clamp-3">{to || m.products_empty()}</span>
              </td>
            </tr>
          ))}
        </SheetTable>
      )}
    </div>
  )
}
