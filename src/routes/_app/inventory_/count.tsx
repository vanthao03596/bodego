import { keepPreviousData, useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import { Button } from '../../../components/button'
import { ChoiceField, FormError, SelectField } from '../../../components/form-fields'
import { ListToolbar } from '../../../components/list'
import { ListFooter } from '../../../components/list-footer'
import { BackLink, ButtonLink } from '../../../components/links'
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
import type { AdjustmentReason, Location, StockRow } from '../../../features/inventory/model'
import { variantName } from '../../../features/products/model'
import type { Page } from '../../../lib/api/types'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { counted, formatCount, parseCount, tidyCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: inventorySortKeys,
  defaultSort: 'product',
  defaultPageSize: 100,
  filters: {
    locationId: z.number().int().positive().optional().catch(undefined),
    low: z.literal('true').optional().catch(undefined),
    idle: z.literal('true').optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/inventory_/count')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loader: ({ context }) => loadQuery(context.queryClient, allLocationsQuery),
  head: () => ({ meta: [{ title: pageTitle(m.stock_count()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: CountPage,
})

/** The first one until another is chosen. */
const locationOf = ({ items }: Page<Location>, chosen: unknown) =>
  items.find(({ id }) => id === chosen) ?? items.at(0)

const name = (row: StockRow) => variantName(row.productTitle, row.variantTitle)

function CountPage() {
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const { locationId: chosen } = Route.useSearch()
  const navigate = Route.useNavigate()
  const location = locationOf(locations, chosen)

  return (
    <div className="space-y-page">
      <RecordHeader
        back={<BackLink to="/inventory">{m.inventory()}</BackLink>}
        title={m.stock_count()}
        description={m.inventory_enter_what_you_counted()}
      />
      {location ? (
        <>
          <ListToolbar placeholder={m.product_or_sku()}>
            <SelectField
              label={m.location()}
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
          title={m.inventory_no_locations_yet()}
          description={m.inventory_add_location_to_have_somewhere()}
          action={<ButtonLink to="/locations">{m.locations()}</ButtonLink>}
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
  text === '' || parseCount(text) <= 1_000_000 ? undefined : m.inventory_enter_0_to_1000000()

function Counts({ locationId }: { locationId: number }) {
  const params = Route.useSearch()
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const canEdit = useCan('inventory.adjust')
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
          if (saved > 0)
            toast.success(m.inventory_updated_stock_of_items({ count: counted(saved) }))
        },
      },
    )

  if (error) throw error
  if (!data) return <ListSkeleton />
  return (
    <div className="space-y-4">
      {refused.length > 0 && (
        <div role="alert" className="text-sm text-danger">
          <p>{m.inventory_items_not_updated({ count: counted(refused.length) })}</p>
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
        <EmptyState title={m.no_items()} description={m.inventory_nothing_matches_this_search()} />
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
      <ListFooter result={data} noun={m.noun_item} />
      {canEdit && (
        <div className="sticky bottom-0 z-20 -mx-1 flex flex-wrap items-end justify-end gap-4 border-t border-border bg-canvas/90 px-1 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
          <p role="status" className="mr-auto self-center text-sm">
            {all.length > 0 &&
              m.inventory_items_counted_differ_from_system({
                count: counted(all.length),
                changed: counted(changed.length),
              })}
          </p>
          {save.error && <FormError error={save.error} className="self-center" />}
          <ChoiceField
            label={m.reason()}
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
            <BusyLabel busy={save.isPending}>{m.inventory_update_stock()}</BusyLabel>
          </Button>
        </div>
      )}
      <UnsavedChangesGuard
        dirty={changed.length > 0}
        saving={false}
        keeps={(next) => locationOf(locations, next.locationId)?.id === locationId}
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
    { id: 'product', header: m.product(), text: name },
    ...(phone ? [] : [{ id: 'sku', header: 'SKU', text: (row: StockRow) => row.sku }]),
    {
      id: 'onHand',
      header: phone ? m.inventory_stock() : m.inventory_stock_in_system(),
      align: 'right',
      text: (row) => formatCount(row.onHand),
    },
    {
      id: 'counted',
      header: m.inventory_counted(),
      align: 'right',
      className: 'min-w-28',
      text: (row) => counts.get(row.id)?.text ?? '',
      format: tidyCount,
      error: countError,
      note: (text, row) => {
        if (text === '') return null
        const delta = parseCount(text) - row.onHand
        return (
          <span className="ml-2 text-xs text-muted-foreground">
            {delta === 0
              ? m.inventory_matches()
              : `${delta > 0 ? m.inventory_over() : m.inventory_short()} ${formatCount(Math.abs(delta))}`}
          </span>
        )
      },
    },
  ]
  return (
    <Sheet
      label={m.inventory_quantity_counted()}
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
