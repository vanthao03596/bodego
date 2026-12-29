import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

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
import { formatCount } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { IgnoredColumns, SheetError, SheetInput, SheetProblems, SheetTable } from './sheet-parts'
import { everyLanguage, t } from '../../../../lib/text'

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
  const latest = useRef(0)

  const make = useMutation({
    mutationFn: async () => {
      const { makeProductSheet } = await import('../../../../features/products/sheet')
      const names = categories.items.map(({ name }) => name)
      download(makeProductSheet(names, hidden), t('san-pham-moi.xlsx'))
    },
  })
  const preview = useMutation(previewImport())
  const check = (rows: Array<SheetRow>, next: typeof options) => {
    setOptions(next)
    preview.mutate({ rows, ...next }, { onSuccess: setResult })
  }
  const open = useMutation({
    mutationFn: async (file: File) => {
      const [{ readXlsx }, { readProductSheet, columnHeading }, written, bytes] = await Promise.all(
        [
          import('../../../../lib/read-xlsx'),
          import('../../../../features/products/sheet'),
          everyLanguage(),
          file.arrayBuffer(),
        ],
      )
      const sheet = readProductSheet(readXlsx(new Uint8Array(bytes)), hidden, written)
      return { name: file.name, ...sheet, heading: columnHeading }
    },
  })
  const choose = (file: File) => {
    const turn = ++latest.current
    setOpened(null)
    setResult(null)
    preview.reset()
    save.reset()
    open.mutate(file, {
      onSuccess: (next) => {
        if (turn !== latest.current) return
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
          toast.success(t('Đã thêm {count} sản phẩm.', { count: formatCount(products) }))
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
      title={t('Nhập sản phẩm từ Excel')}
      submitLabel={
        products > 0
          ? t('Thêm {count} sản phẩm', { count: formatCount(products) })
          : t('Thêm sản phẩm')
      }
      cancelLabel={added ? t('Đóng') : undefined}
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
            {t('1. Tải file mẫu')}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t(
              'Mỗi dòng là một biến thể, như áo đen size M. Các dòng cùng tên là một sản phẩm. File có sẵn trang Ví dụ và trang Cách điền.',
            )}
          </p>
        </div>
        <Button
          className="justify-self-start"
          disabled={make.isPending}
          onClick={() => make.mutate()}
        >
          <DownloadIcon />
          <BusyLabel busy={make.isPending}>{t('Tải file mẫu')}</BusyLabel>
        </Button>
        <SheetError error={make.error} />
      </section>

      <SheetInput name={opened?.name} error={open.error} onChoose={choose} />

      {opened && (
        <section aria-labelledby="sheet-check" className="grid gap-3">
          <h3 id="sheet-check" className="text-sm font-semibold">
            {t('3. Kiểm tra trước khi thêm')}
          </h3>
          {opened.ignored.length > 0 && (
            <IgnoredColumns>
              {t('Bỏ qua cột không có trong file mẫu: {names}.', {
                names: opened.ignored.join(', '),
              })}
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
                    label={t('Tạo {count} danh mục mới', {
                      count: formatCount(result.newCategories.length),
                    })}
                    hint={t(
                      'Hãy xem có tên nào gõ nhầm không. Khi chưa chọn, sản phẩm của các danh mục này được thêm mà chưa có danh mục.',
                    )}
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
                      label={t('Trạng thái')}
                      hint={t('Khách chưa thấy bản nháp. Bạn có thể thêm ảnh trước rồi mới bán.')}
                      options={['draft', 'active']}
                      labels={productStatusLabels}
                      value={options.status}
                      onValueChange={(status) => status && setOptions({ ...options, status })}
                    />
                    {result.stock > 0 && locations.items.length > 1 && (
                      <RecordField
                        label={t('Nhập tồn kho vào')}
                        options={locations.items}
                        value={options.locationId}
                        onValueChange={(id) =>
                          setOptions({ ...options, locationId: id ?? undefined })
                        }
                      />
                    )}
                    <div className="grid gap-1.5">
                      <p className="text-[0.8125rem] font-medium">{t('Kênh bán hàng')}</p>
                      <CheckboxGroup
                        label={t('Kênh bán hàng')}
                        empty={t('Chưa có kênh nào.')}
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
  const added = { products: formatCount(products), variants: formatCount(variants) }
  const summary =
    stock > 0
      ? t('Sẽ thêm {products} sản phẩm với {variants} biến thể, tồn kho {stock}.', {
          ...added,
          stock: formatCount(stock),
        })
      : t('Sẽ thêm {products} sản phẩm với {variants} biến thể.', added)
  return (
    <div>
      <p role="status" className="font-medium">
        {products > 0 ? summary : t('Không có sản phẩm nào để thêm.')}
        {skipped > 0 && ` ${t('Bỏ qua {count} sản phẩm có lỗi.', { count: formatCount(skipped) })}`}
      </p>
      {existing > 0 && (
        <p className="break-words text-muted-foreground">
          {t('Bỏ qua {count} sản phẩm đã có trong cửa hàng: {names}', {
            count: formatCount(existing),
            names,
          })}
          {existing > NAMES &&
            ` ${t('và {count} sản phẩm khác', { count: formatCount(existing - NAMES) })}`}
          .
        </p>
      )}
    </div>
  )
}

const Products = ({ result: { items, products } }: { result: ImportResult }) => (
  <SheetTable
    label={t('Sản phẩm sẽ thêm')}
    headings={[
      { text: t('Sản phẩm // one'), className: 'w-2/5' },
      { text: t('Danh mục // one') },
      { text: t('Giá'), className: 'text-right' },
      { text: t('Biến thể'), className: 'w-24 text-right' },
      { text: t('Tồn kho // how many'), className: 'w-24 text-right' },
    ]}
    shown={items.length}
    total={products}
    noun={t('sản phẩm // noun')}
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
          {item.category || <span className="text-muted-foreground">{t('Không có')}</span>}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">
          {formatMoney(item.minPrice)}
          {item.maxPrice > item.minPrice && (
            <span className="block text-muted-foreground">
              {t('đến {price}', { price: formatMoney(item.maxPrice) })}
            </span>
          )}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{formatCount(item.variants)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{formatCount(item.stock)}</td>
      </tr>
    ))}
  </SheetTable>
)
