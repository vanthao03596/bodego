import { keepPreviousData, useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import { Button } from '../../../components/button'
import { ChoiceField, SelectField } from '../../../components/form-fields'
import { ListToolbar } from '../../../components/list'
import { ListFooter } from '../../../components/list-footer'
import { ButtonLink } from '../../../components/links'
import { RecordHeader } from '../../../components/record'
import { Sheet } from '../../../components/sheet'
import type { SheetColumn } from '../../../components/sheet'
import { toast } from '../../../components/toaster'
import { EmptyState, ListSkeleton, BusyLabel } from '../../../components/ui'
import { UnsavedChangesGuard } from '../../../components/unsaved-changes-guard'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery, countStock, inventoryResource } from '../../../features/inventory/api'
import {
  adjustmentReasonLabels,
  adjustmentReasons,
  inventorySortKeys,
} from '../../../features/inventory/model'
import type { AdjustmentReason, StockRow } from '../../../features/inventory/model'
import { variantName } from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, parseCount, tidyCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { errorMessage } from '../../../lib/utils'

const search = createListSearch({
  sortKeys: inventorySortKeys,
  defaultSort: 'product',
  defaultPageSize: 100,
  filters: {
    locationId: z.number().int().positive().optional().catch(undefined),
    low: z.literal('true').optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/inventory_/count')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loader: ({ context }) => loadQuery(context.queryClient, allLocationsQuery),
  head: () => ({ meta: [{ title: pageTitle('Kiểm kho') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: CountPage,
})

const name = (row: StockRow) => variantName(row.productTitle, row.variantTitle)

function CountPage() {
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const { locationId: chosen } = Route.useSearch()
  const navigate = Route.useNavigate()
  const location = locations.items.find(({ id }) => id === chosen) ?? locations.items.at(0)

  return (
    <div className="space-y-5">
      <RecordHeader
        back={
          <ButtonLink to="/inventory" variant="ghost" size="sm" className="-ml-2.5">
            Tồn kho
          </ButtonLink>
        }
        title="Kiểm kho"
        description="Nhập số đếm được ở kho. Ô để trống giữ nguyên tồn."
      />
      {location ? (
        <>
          <ListToolbar placeholder="Sản phẩm hoặc SKU">
            <SelectField
              label="Địa điểm"
              options={locations.items.map(({ id, name: label }) => ({ value: String(id), label }))}
              value={String(location.id)}
              onValueChange={(id) =>
                navigate({
                  search: (prev) => ({ ...prev, locationId: Number(id), page: 1 }),
                  resetScroll: false,
                })
              }
            />
          </ListToolbar>
          {/* What was counted belongs to one location. */}
          <Counts key={location.id} locationId={location.id} />
        </>
      ) : (
        <EmptyState
          title="Chưa có địa điểm nào"
          description="Thêm một địa điểm để có nơi chứa hàng."
          action={<ButtonLink to="/locations">Địa điểm</ButtonLink>}
        />
      )}
    </div>
  )
}

interface Count {
  row: StockRow
  text: string
}

const countError = (text: string) =>
  text === '' || parseCount(text) <= 1_000_000 ? undefined : 'Nhập từ 0 đến 1.000.000.'

function Counts({ locationId }: { locationId: number }) {
  const params = Route.useSearch()
  const canEdit = useCanEdit()
  const { data, isPlaceholderData, error } = useQuery({
    ...inventoryResource.queries.list({ ...params, locationId }),
    placeholderData: keepPreviousData,
  })
  // Kept while paging and searching, so that a whole shelf can be saved at once.
  const [counts, setCounts] = useState<ReadonlyMap<number, Count>>(new Map())
  // Their stock moved during the count, so they have to be counted again.
  const [refused, setRefused] = useState<Array<{ row: StockRow; error: string }>>([])
  const [reason, setReason] = useState<AdjustmentReason>('correction')
  const [key, setKey] = useState(() => crypto.randomUUID())
  const save = useMutation(countStock())

  const all = [...counts.values()]
  const wrong = all.some(({ text }) => countError(text) !== undefined)
  const changed = all.filter(({ row, text }) => parseCount(text) !== row.onHand)

  const submit = () =>
    save.mutate(
      {
        key,
        locationId,
        reason,
        items: changed.map(({ row, text }) => ({
          id: row.id,
          was: row.onHand,
          counted: parseCount(text),
        })),
      },
      {
        onSuccess: (results) => {
          const errors = new Map(results.map((result) => [result.id, result.error]))
          const left = changed.flatMap(({ row }) => {
            const message = errors.get(row.id)
            return message ? [{ row, error: message }] : []
          })
          setRefused(left)
          setCounts(new Map())
          // Another count of the same item has to count.
          setKey(crypto.randomUUID())
          const saved = changed.length - left.length
          if (saved > 0) toast.success(`Đã cập nhật tồn của ${formatCount(saved)} mặt hàng.`)
        },
      },
    )

  if (error) throw error
  if (!data) return <ListSkeleton />
  return (
    <div className="space-y-4">
      {refused.length > 0 && (
        <div role="alert" className="text-sm text-(--ui-destructive)">
          <p>Chưa cập nhật được {formatCount(refused.length)} mặt hàng:</p>
          <ul className="list-disc pl-5">
            {refused.map((count) => (
              <li key={count.row.id}>
                {name(count.row)}: {count.error}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.items.length === 0 ? (
        <EmptyState
          title="Không có mặt hàng nào"
          description="Không có kết quả nào khớp với từ khóa."
        />
      ) : (
        <div inert={isPlaceholderData || save.isPending}>
          <CountSheet
            // Other rows, or the same ones with new stock, start a new sheet.
            key={JSON.stringify([params, key, isPlaceholderData])}
            items={data.items}
            counts={counts}
            readOnly={!canEdit}
            onCount={setCounts}
          />
        </div>
      )}
      <ListFooter result={data} noun="mặt hàng" />
      {canEdit && (
        <div className="sticky bottom-0 z-20 -mx-1 flex flex-wrap items-end justify-end gap-4 border-t border-gray-200 bg-gray-50/90 px-1 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur dark:border-gray-800 dark:bg-gray-950/90">
          <p role="status" className="mr-auto self-center text-sm">
            {all.length > 0 &&
              `Đã đếm ${formatCount(all.length)} mặt hàng, ${formatCount(changed.length)} lệch so với hệ thống.`}
          </p>
          {save.error && (
            <p role="alert" className="self-center text-sm text-(--ui-destructive)">
              Không lưu được: {errorMessage(save.error)}
            </p>
          )}
          <ChoiceField
            label="Lý do"
            options={adjustmentReasons}
            labels={adjustmentReasonLabels}
            value={reason}
            onValueChange={(next) => next && setReason(next)}
          />
          <Button
            variant="primary"
            disabled={changed.length === 0 || wrong || save.isPending}
            onClick={submit}
          >
            <BusyLabel busy={save.isPending}>Cập nhật tồn kho</BusyLabel>
          </Button>
        </div>
      )}
      <UnsavedChangesGuard
        dirty={changed.length > 0}
        saving={false}
        keeps={(next) => (next.locationId ?? locationId) === locationId}
      />
    </div>
  )
}

function CountSheet({
  items,
  counts,
  readOnly,
  onCount,
}: {
  items: Array<StockRow>
  counts: ReadonlyMap<number, Count>
  readOnly: boolean
  onCount: (update: (counts: ReadonlyMap<number, Count>) => ReadonlyMap<number, Count>) => void
}) {
  // The list can refresh in the background. What was counted belongs to these rows.
  const [rows] = useState(items)
  const phone = useIsPhone()
  const columns: Array<SheetColumn<StockRow>> = [
    { id: 'product', header: 'Sản phẩm', text: name },
    ...(phone ? [] : [{ id: 'sku', header: 'SKU', text: (row: StockRow) => row.sku }]),
    {
      id: 'onHand',
      header: phone ? 'Tồn' : 'Tồn trên hệ thống',
      align: 'right',
      text: (row) => formatCount(row.onHand),
    },
    {
      id: 'counted',
      header: 'Đếm được',
      align: 'right',
      className: 'min-w-28',
      text: (row) => counts.get(row.id)?.text ?? '',
      format: tidyCount,
      error: countError,
      note: (text, row) => {
        if (text === '') return null
        const delta = parseCount(text) - row.onHand
        return (
          <span className="ml-2 text-xs text-gray-600 dark:text-gray-400">
            {delta === 0
              ? 'khớp'
              : `${delta > 0 ? 'thừa' : 'thiếu'} ${formatCount(Math.abs(delta))}`}
          </span>
        )
      },
    },
  ]
  return (
    <Sheet
      label="Số đếm được"
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      rowLabel={name}
      readOnly={readOnly}
      onValueChange={(cells) =>
        onCount((before) => {
          const next = new Map(before)
          rows.forEach((row, index) => {
            const text = cells[index].at(-1) ?? ''
            if (text === (next.get(row.id)?.text ?? '')) return
            if (text === '') next.delete(row.id)
            else next.set(row.id, { row, text })
          })
          return next
        })
      }
    />
  )
}
