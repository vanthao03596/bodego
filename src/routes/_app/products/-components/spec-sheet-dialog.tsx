import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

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
import { formatCount, today } from '../../../../lib/format'
import { IgnoredColumns, SheetError, SheetInput, SheetProblems, SheetTable } from './sheet-parts'
import { everyLanguage, t } from '../../../../lib/text'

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
  const latest = useRef(0)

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
      download(makeSheet(items, columns), t('thong-so-{date}.xlsx', { date: today() }))
    },
  })
  const preview = useMutation(previewSheet())
  const check = (sheet: FilledSheet, next: typeof options) => {
    setOptions(next)
    preview.mutate({ ...sheet, ...next }, { onSuccess: setResult })
  }
  const open = useMutation({
    mutationFn: async (file: File) => {
      const [{ readXlsx }, { readSheet }, written, bytes] = await Promise.all([
        import('../../../../lib/read-xlsx'),
        import('../../../../features/specs/sheet'),
        everyLanguage(),
        file.arrayBuffer(),
      ])
      const cells = readXlsx(new Uint8Array(bytes))
      const { unknown, ...sheet } = readSheet(cells, specs.items, written)
      return { name: file.name, sheet, unknown }
    },
  })
  const choose = (file: File) => {
    const turn = ++latest.current
    setOpened(null)
    setResult(null)
    preview.reset()
    open.mutate(file, {
      onSuccess: (next) => {
        if (turn !== latest.current) return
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
        title={t('Nhập thông số từ Excel')}
        submitLabel={t('Đóng')}
        pending={false}
        error={null}
        onSubmit={onClose}
        onClose={onClose}
      >
        <p className="text-sm">{t('Cửa hàng chưa có thông số nào. Hãy thêm thông số trước.')}</p>
        <ButtonLink to="/specs">{t('Mở trang Thông số')}</ButtonLink>
      </FormDialog>
    )
  }
  return (
    <FormDialog
      title={t('Nhập thông số từ Excel')}
      submitLabel={
        products > 0 ? t('Lưu {count} sản phẩm', { count: formatCount(products) }) : t('Lưu')
      }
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
                t('Đã cập nhật thông số của {count} sản phẩm.', {
                  count: formatCount(saved.products),
                }),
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
            {t('1. Tải file mẫu')}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t(
              'Mỗi dòng là một sản phẩm, mỗi cột là một thông số, đã điền sẵn những gì đang có. Ô nhiều giá trị thì cách nhau bằng dấu chấm phẩy, như Cotton; Linen.',
            )}
          </p>
        </div>
        {canExport ? (
          <div className="flex flex-wrap items-end gap-3">
            <RecordField
              label={t('Sản phẩm trong danh mục')}
              emptyLabel={t('Tất cả danh mục')}
              options={categories.items}
              value={category}
              onValueChange={setCategory}
              className="min-w-56"
            />
            <Button disabled={make.isPending} onClick={() => make.mutate()}>
              <DownloadIcon />
              <BusyLabel busy={make.isPending}>{t('Tải file mẫu')}</BusyLabel>
            </Button>
          </div>
        ) : (
          <p className="text-sm">
            {t('Vai trò của bạn không được xuất file. Hãy nhờ người có quyền này tải file mẫu.')}
          </p>
        )}
        <SheetError error={make.error} />
      </section>

      <SheetInput name={opened?.name} error={open.error} onChoose={choose} />

      {opened && (
        <section aria-labelledby="sheet-check" className="grid gap-3">
          <h3 id="sheet-check" className="text-sm font-semibold">
            {t('3. Kiểm tra trước khi lưu')}
          </h3>
          {opened.unknown.length > 0 && (
            <IgnoredColumns>
              {t('Bỏ qua cột không có trong danh sách thông số: {names}.', {
                names: opened.unknown.join(', '),
              })}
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
          ? t('Sẽ đổi {count} ô của {products} sản phẩm.', {
              count: formatCount(cells),
              products: formatCount(products),
            })
          : t('Không có gì khác với thông số đang có.')}
        {skipped > 0 && ` ${t('Bỏ qua {count} chỗ có lỗi.', { count: formatCount(skipped) })}`}
      </p>
      {added > 0 && (
        <div className="grid gap-2 rounded-md bg-warning-subtle px-3 py-2">
          <CheckboxField
            label={t('Thêm {count} giá trị mới vào danh sách', { count: formatCount(added) })}
            hint={t(
              'Hãy xem có giá trị nào gõ nhầm không. Khi chưa chọn, các ô có giá trị mới được bỏ qua.',
            )}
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
        label={t('Ô trống thì xóa thông số đang có')}
        hint={t('Khi chưa chọn, ô trống được giữ nguyên như hiện tại.')}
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
          label={t('Các thay đổi')}
          headings={[{ text: t('Thông số // one') }, { text: t('Đang có') }, { text: t('Sẽ là') }]}
          shown={changes.length}
          total={cells}
          noun={t('chỗ // noun')}
        >
          {changes.map(({ line, title, spec, from, to }) => (
            <tr key={`${line} ${spec}`}>
              <td className="px-3 py-2">
                <span className="block font-medium">{spec}</span>
                <span className="text-muted-foreground">{title}</span>
              </td>
              <td className="px-3 py-2 text-muted-foreground">
                <span className="line-clamp-3">{from || t('Trống')}</span>
              </td>
              <td className="px-3 py-2 font-medium">
                <span className="line-clamp-3">{to || t('Trống')}</span>
              </td>
            </tr>
          ))}
        </SheetTable>
      )}
    </div>
  )
}
