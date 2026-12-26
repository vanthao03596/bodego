import { Navigate, useNavigate, useSearch } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { useEffect, useEffectEvent, useState } from 'react'
import type { Key, ReactNode } from 'react'

import type { Page, SortDirection } from '../lib/api/types'
import type { PageSize } from '../lib/crud/list-search'
import { useIsPhone } from '../lib/use-is-phone'
import { useIsRefreshing } from '../lib/use-is-refreshing'
import { cn } from '../lib/utils'
import { DataTable } from './data-table'
import type { Column, Selection } from './data-table'
import { ListFooter } from './list-footer'
import { ButtonLink, FilterChipLink, SortLink } from './links'
import { ChoiceField, DateField, SelectField } from './form-fields'
import { SearchInput } from './search-input'
import { buttonLook } from './styles'
import { EmptyState } from './ui'

/*
 * The parts every list page has in common: search box, filters, table, pages.
 * All of their state is in the URL. These components work on any route whose
 * search comes from `createListSearch`, so their links are relative ("stay on
 * this page and change these params") instead of naming a route.
 */

export interface ListParams {
  q: string
  sort: string
  dir: SortDirection
  page: number
  pageSize: PageSize
}

/** The params of the current list, whichever it is. */
function useListParams() {
  return useSearch({ strict: false, structuralSharing: false }) satisfies Partial<ListParams>
}

interface ListToolbarProps {
  placeholder: string
  /** The values of the filters: undefined or an empty list for those that aren't set. */
  filters?: ReadonlyArray<unknown>
  /** The filters. On a phone they're behind a button. */
  children?: ReactNode
}

export function ListToolbar({ placeholder, filters = [], children }: ListToolbarProps) {
  const { q = '' } = useListParams()
  const navigate = useNavigate()
  const phone = useIsPhone()
  const active = filters.filter((value) =>
    Array.isArray(value) ? value.length > 0 : value !== undefined,
  ).length

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <SearchInput
        label="Tìm kiếm"
        placeholder={placeholder}
        value={q}
        className="min-w-0 flex-1 md:w-64 md:flex-none"
        // Typing replaces the history entry instead of adding one per keystroke.
        onSearch={(next) =>
          navigate({
            to: '.',
            search: (prev) => ({ ...prev, q: next, page: 1 }),
            replace: true,
            resetScroll: false,
          })
        }
      />
      {phone && children ? (
        <FilterDrawer active={active}>{children}</FilterDrawer>
      ) : (
        <>
          {children}
          {(q !== '' || active > 0) && <ClearFilters variant="ghost" />}
        </>
      )}
    </div>
  )
}

function FilterDrawer({ active, children }: { active: number; children: ReactNode }) {
  return (
    <Drawer>
      <DrawerTrigger>{active > 0 ? `Bộ lọc (${active})` : 'Bộ lọc'}</DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent className="overflow-y-auto">
        <DrawerTitle>Bộ lọc</DrawerTitle>
        <div className="grid gap-4">{children}</div>
        <div className="flex justify-end gap-2">
          {active > 0 && <ClearFilters variant="ghost" />}
          <DrawerClose {...buttonLook({ variant: 'primary' })}>Xem kết quả</DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

/** Clears the filters but keeps how the list is sorted and paged. */
function ClearFilters({ variant }: { variant?: 'ghost' }) {
  const { sort, dir, pageSize } = useListParams()
  return (
    <ButtonLink
      to="."
      search={{ sort, dir, pageSize } as never}
      variant={variant}
      resetScroll={false}
    >
      Xóa bộ lọc
    </ButtonLink>
  )
}

interface FilterChipsProps<T extends string> {
  label: string
  /** The search param. */
  param: string
  options: ReadonlyArray<T>
  labels: Record<T, string>
  /** What is selected now: a list when several can be, otherwise one or none. */
  value: ReadonlyArray<T> | T | undefined
}

/** A row of filters to switch on and off. */
export function FilterChips<T extends string>({
  label,
  param,
  options,
  labels,
  value,
}: FilterChipsProps<T>) {
  const isList = (v: typeof value): v is ReadonlyArray<T> => Array.isArray(v)
  const toggle = (option: T) => {
    if (!isList(value)) return value === option ? undefined : option
    return value.includes(option) ? value.filter((other) => other !== option) : [...value, option]
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[0.8125rem] font-medium">{label}</span>
      <div role="group" aria-label={label} className="flex min-h-8 flex-wrap items-center gap-1.5">
        {options.map((option) => (
          <FilterChipLink
            key={option}
            to="."
            search={(prev) => ({ ...prev, [param]: toggle(option), page: 1 })}
            selected={isList(value) ? value.includes(option) : value === option}
            resetScroll={false}
          >
            {labels[option]}
          </FilterChipLink>
        ))}
      </div>
    </div>
  )
}

interface SelectFilterProps<T extends string> {
  label: string
  /** The search param. */
  param: string
  options: ReadonlyArray<T>
  labels: Record<T, string>
  value: T | undefined
}

/** One choice out of several, where a row of chips would take too much room. */
export function SelectFilter<T extends string>({ param, ...props }: SelectFilterProps<T>) {
  const navigate = useNavigate()
  return (
    <ChoiceField
      {...props}
      emptyLabel="Tất cả"
      onValueChange={(next) =>
        void navigate({
          to: '.',
          search: (prev) => ({ ...prev, [param]: next, page: 1 }),
          resetScroll: false,
        })
      }
    />
  )
}

interface DateFilterProps {
  label: string
  /** The search param. */
  param: string
  /** `YYYY-MM-DD`. */
  value: string | undefined
}

/** A date in the URL. It waits until the typing stops, like the search box. */
export function DateFilter({ label, param, value }: DateFilterProps) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<string | null>(value ?? null)
  const [typing, setTyping] = useState(false)
  // Follow the URL when something else changes it: the back button, "Xóa bộ lọc".
  const [known, setKnown] = useState(value)
  if (value !== known) {
    setKnown(value)
    if (!typing) setDraft(value ?? null)
  }

  const commit = useEffectEvent(() => {
    setTyping(false)
    if ((draft ?? undefined) === value) return
    void navigate({
      to: '.',
      search: (prev) => ({ ...prev, [param]: draft ?? undefined, page: 1 }),
      replace: true,
      resetScroll: false,
    })
  })
  useEffect(() => {
    // A year that's still being typed reads as 0002 or 0020.
    if (!typing || (draft !== null && draft < '1000')) return
    const timer = setTimeout(() => commit(), 500)
    return () => clearTimeout(timer)
  }, [typing, draft])

  return (
    <DateField
      label={label}
      value={draft}
      onValueChange={(next) => {
        setDraft(next)
        setTyping(true)
      }}
    />
  )
}

interface ListResultsProps<TRow, TSortKey extends string> {
  data: Page<TRow>
  caption: string
  noun: string
  columns: ReadonlyArray<Column<TRow, TSortKey>>
  rowKey: (row: TRow) => Key
  sort: { sort: TSortKey; dir: SortDirection }
  selection?: Selection<TRow>
}

export function ListResults<TRow, TSortKey extends string>({
  data,
  caption,
  noun,
  columns,
  rowKey,
  sort,
  selection,
}: ListResultsProps<TRow, TSortKey>) {
  const navigate = useNavigate()
  const refreshing = useIsRefreshing()
  const phone = useIsPhone()

  // A bookmarked page number can outlive the data behind it.
  if (data.pageCount > 0 && data.page > data.pageCount) {
    return <Navigate to="." search={(prev) => ({ ...prev, page: data.pageCount })} replace />
  }

  if (data.items.length === 0) {
    return (
      <EmptyState
        title={`Không có ${noun} nào`}
        description="Không có kết quả nào khớp với từ khóa và bộ lọc."
        action={<ClearFilters />}
      />
    )
  }

  return (
    <div className={cn('space-y-4 transition-opacity', refreshing && 'opacity-60')}>
      {phone && <SortField columns={columns} sort={sort} />}
      <DataTable
        caption={caption}
        columns={columns}
        rows={data.items}
        rowKey={rowKey}
        sort={sort}
        selection={selection}
        renderSortLink={(next, props) => (
          <SortLink
            {...props}
            to="."
            search={(prev) => ({ ...prev, ...(next as object), page: 1 })}
          />
        )}
      />
      <ListFooter
        result={data}
        noun={noun}
        onPageSizeChange={(pageSize) =>
          navigate({ to: '.', search: (prev) => ({ ...prev, pageSize, page: 1 }) })
        }
      />
    </div>
  )
}

/** Sorts the cards on a phone, which have no headers to press. */
function SortField<TRow, TSortKey extends string>({
  columns,
  sort,
}: Pick<ListResultsProps<TRow, TSortKey>, 'columns' | 'sort'>) {
  const navigate = useNavigate()
  const options = columns.flatMap(({ header, sortKey }) =>
    sortKey === undefined || typeof header !== 'string'
      ? []
      : (['desc', 'asc'] as const).map((dir) => ({
          value: `${sortKey} ${dir}`,
          label: `${header}, ${dir === 'asc' ? 'tăng dần' : 'giảm dần'}`,
        })),
  )
  return (
    <SelectField
      label="Sắp xếp"
      className="flex-row items-center gap-2 whitespace-nowrap"
      options={options}
      value={`${sort.sort} ${sort.dir}`}
      onValueChange={(value) => {
        const [key, dir] = value.split(' ')
        void navigate({
          to: '.',
          search: (prev) => ({ ...prev, sort: key, dir, page: 1 }) as never,
          resetScroll: false,
        })
      }}
    />
  )
}
