import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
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
import { download } from '../../../../lib/download'
import { formatCount } from '../../../../lib/format'
import { errorMessage } from '../../../../lib/utils'

const MAX_BYTES = 10_000_000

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
      download(makeSheet(items, columns), `thong-so-${new Date().toLocaleDateString('sv')}.xlsx`)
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
      const { unknown, ...sheet } = readSheet(readXlsx(new Uint8Array(bytes)), specs.items)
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
        title="Nhập thông số từ Excel"
        submitLabel="Đóng"
        pending={false}
        error={null}
        onSubmit={onClose}
        onClose={onClose}
      >
        <p className="text-sm">Cửa hàng chưa có thông số nào. Hãy thêm thông số trước.</p>
        <ButtonLink to="/specs">Mở trang Thông số</ButtonLink>
      </FormDialog>
    )
  }
  return (
    <FormDialog
      title="Nhập thông số từ Excel"
      submitLabel={products > 0 ? `Lưu ${formatCount(products)} sản phẩm` : 'Lưu'}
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
              toast.success(`Đã cập nhật thông số của ${formatCount(saved.products)} sản phẩm.`)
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
            1. Tải file mẫu
          </h3>
          <p className="text-sm text-muted-foreground">
            Mỗi dòng là một sản phẩm, mỗi cột là một thông số, đã điền sẵn những gì đang có. Ô nhiều
            giá trị thì cách nhau bằng dấu chấm phẩy, như Cotton; Linen.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <RecordField
            label="Sản phẩm trong danh mục"
            emptyLabel="Tất cả danh mục"
            options={categories.items}
            value={category}
            onValueChange={setCategory}
            className="min-w-56"
          />
          <Button disabled={make.isPending} onClick={() => make.mutate()}>
            <DownloadIcon />
            <BusyLabel busy={make.isPending}>Tải file mẫu</BusyLabel>
          </Button>
        </div>
        {make.error && <Problem>{errorMessage(make.error)}</Problem>}
      </section>

      <section aria-labelledby="sheet-open" className="grid gap-3">
        <h3 id="sheet-open" className="text-sm font-semibold">
          2. Chọn file đã điền
        </h3>
        <FileInput
          accept=".xlsx"
          maxSize={MAX_BYTES}
          // Read at once, so this holds none itself.
          value={[]}
          onValueChange={(files) => files[0] && choose(files[0])}
          onReject={([rejected]) =>
            toast.error(
              rejected.reasons.includes('file-too-large')
                ? 'File lớn hơn 10 MB. Hãy chia thành nhiều file.'
                : 'Chỉ đọc được file .xlsx. Hãy lưu lại từ Excel hoặc Google Sheets dạng này.',
            )
          }
          // What's in it is announced once it has been read.
          announcement={() => null}
          className="max-w-none"
        >
          <FileInputDropzone className="flex-row flex-wrap justify-start gap-3 p-4 text-start">
            <FileInputTrigger className="mt-0! bg-surface">
              {opened ? 'Chọn file khác' : 'Chọn file'}
            </FileInputTrigger>
            <p className="min-w-0 text-sm break-words">
              {opened ? opened.name : 'hoặc kéo file .xlsx vào đây'}
            </p>
          </FileInputDropzone>
        </FileInput>
        {open.error && <Problem>{errorMessage(open.error)}</Problem>}
      </section>

      {opened && (
        <section aria-labelledby="sheet-check" className="grid gap-3">
          <h3 id="sheet-check" className="text-sm font-semibold">
            3. Kiểm tra trước khi lưu
          </h3>
          {opened.unknown.length > 0 && (
            <p className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">
              Bỏ qua cột không có trong danh sách thông số: {opened.unknown.join(', ')}.
            </p>
          )}
          {preview.error && <Problem>{errorMessage(preview.error)}</Problem>}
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

const Problem = ({ children }: { children: string }) => (
  <p role="alert" className="text-sm text-danger">
    {children}
  </p>
)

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
          ? `Sẽ đổi ${formatCount(cells)} ô của ${formatCount(products)} sản phẩm.`
          : 'Không có gì khác với thông số đang có.'}
        {skipped > 0 && ` Bỏ qua ${formatCount(skipped)} chỗ có lỗi.`}
      </p>
      {added > 0 && (
        <div className="grid gap-2 rounded-md bg-warning-subtle px-3 py-2">
          <CheckboxField
            label={`Thêm ${formatCount(added)} giá trị mới vào danh sách`}
            hint="Hãy xem có giá trị nào gõ nhầm không. Khi chưa chọn, các ô có giá trị mới được bỏ qua."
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
        label="Ô trống thì xóa thông số đang có"
        hint="Khi chưa chọn, ô trống được giữ nguyên như hiện tại."
        checked={options.clear}
        disabled={busy}
        onCheckedChange={(clear) => onOptionsChange({ ...options, clear })}
      />
      {problems.length > 0 && (
        <div className="grid gap-1.5">
          <h4 className="font-medium">Chỗ có lỗi</h4>
          <ul className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-border px-3 py-2">
            {problems.map(({ line, spec, message }) => (
              <li key={`${line} ${spec}`} className="break-words">
                <span className="text-muted-foreground">
                  Dòng {line}
                  {spec && `, ${spec}`}:
                </span>{' '}
                {message}
              </li>
            ))}
          </ul>
          <Rest shown={problems.length} total={skipped} />
        </div>
      )}
      {changes.length > 0 && (
        <div className="grid gap-1.5">
          <div
            // A box that scrolls can be reached with the keyboard.
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            role="region"
            aria-label="Các thay đổi"
            className="max-h-72 overflow-auto rounded-md border border-border"
          >
            <table className="w-full table-fixed text-left">
              <thead className="text-xs text-muted-foreground *:*:sticky *:*:top-0 *:*:bg-surface">
                <tr>
                  {['Thông số', 'Đang có', 'Sẽ là'].map((heading) => (
                    <th key={heading} scope="col" className="px-3 py-2 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-divider align-top *:*:break-words">
                {changes.map(({ line, title, spec, from, to }) => (
                  <tr key={`${line} ${spec}`}>
                    <td className="px-3 py-2">
                      <span className="block font-medium">{spec}</span>
                      <span className="text-muted-foreground">{title}</span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      <span className="line-clamp-3">{from || 'Trống'}</span>
                    </td>
                    <td className="px-3 py-2 font-medium">
                      <span className="line-clamp-3">{to || 'Trống'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Rest shown={changes.length} total={cells} />
        </div>
      )}
    </div>
  )
}

const Rest = ({ shown, total }: { shown: number; total: number }) =>
  total > shown && (
    <p className="text-muted-foreground">
      Đang hiện {formatCount(shown)} chỗ đầu tiên trong {formatCount(total)}.
    </p>
  )
