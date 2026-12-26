import { Navigate, useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useState } from 'react'
import type { Key, ReactNode } from 'react'

import type { Page, SortDirection } from '../lib/api/types'
import type { PageSize } from '../lib/crud/list-search'
import { useIsRefreshing } from '../lib/use-is-refreshing'
import { cn } from '../lib/utils'
import { DataTable } from './data-table'
import type { Column, Selection } from './data-table'
import { ListFooter } from './list-footer'
import { ButtonLink, FilterChipLink, SortLink } from './links'
import { ChoiceField, DateField } from './form-fields'
import { SearchInput } from './search-input'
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
  /** Whether any filter besides the search text is set. */
  filtered?: boolean
  /** The filters. */
  children?: ReactNode
}

export function ListToolbar({ placeholder, filtered = false, children }: ListToolbarProps) {
  const { q = '' } = useListParams()
  const navigate = useNavigate()

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <SearchInput
        label="Tìm kiếm"
        placeholder={placeholder}
        value={q}
        className="w-full sm:w-64"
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
      {children}
      {(q !== '' || filtered) && <ClearFilters variant="ghost" />}
    </div>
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
