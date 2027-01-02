import { Navigate, useNavigate, useSearch } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { useEffect, useRef } from 'react'
import type { ComponentProps, Key, ReactNode } from 'react'

import type { Page, QueryParams, SortDirection } from '../lib/api/types'
import { formatCount, formatDate } from '../lib/format'
import { useColumns, useOpenView, useSavedViews } from '../lib/list-settings'
import { useIsPhone } from '../lib/use-is-phone'
import { useIsRefreshing } from '../lib/use-is-refreshing'
import { cn } from '../lib/utils'
import type { Cell } from '../lib/xlsx'
import { ColumnPicker } from './column-picker'
import { DataTable } from './data-table'
import type { Column, Peek, Selection } from './data-table'
import { DateRangeField } from './date-range-field'
import { ExportButton, useCanExport } from './export-button'
import { CloseIcon, PlusIcon } from './icons'
import { ListFooter } from './list-footer'
import { ButtonLink, FilterChipLink, SortLink, ViewLink } from './links'
import { ChoiceField, RecordField, SelectField } from './form-fields'
import { SaveView, ViewMenu } from './saved-views'
import { SearchInput } from './search-input'
import { buttonLook } from './styles'
import { EmptyState } from './ui'
import { m } from '../lib/text'
import type { Noun } from '../lib/text'

/*
 * The parts every list page has in common: search box, filters, table, pages.
 * All of their state is in the URL. These components work on any route whose
 * search comes from `createListSearch`, so their links are relative ("stay on
 * this page and change these params") instead of naming a route.
 */

interface ListView {
  label: string
  /** The search params that make this view, e.g. `{ needs: 'shipping' }`. */
  search: object
  /** How many rows it has, once known. */
  count?: number
  selected: boolean
}

interface ListViewsProps {
  list?: string
  label: string
  views: ReadonlyArray<ListView>
}

/**
 * Tabs above a list for the filters that people work from, then the ones they saved
 * themselves. Each starts without other filters.
 */
function ListViews({ list, label, views }: ListViewsProps) {
  const { sort, dir, pageSize } = useSearch({ strict: false })
  const saved = useSavedViews(list)
  const open = useOpenView(list)
  const bar = useRef<HTMLElement>(null)
  const selected = open
    ? views.length + saved.indexOf(open)
    : views.findIndex((view) => view.selected)
  const counted = views.some(({ count }) => count !== undefined)
  // On a phone the tabs scroll sideways, and a link can open one that is out of view.
  // The numbers come later and push it away again.
  useEffect(() => {
    bar.current?.children[selected]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected, counted])

  return (
    <div className="border-b border-border">
      <nav
        ref={bar}
        aria-label={label}
        className="-mb-px flex [scrollbar-width:none] gap-5 overflow-x-auto"
      >
        {views.map((view) => (
          <ViewLink
            key={view.label}
            to="."
            search={{ sort, dir, pageSize, ...view.search } as never}
            selected={!open && view.selected}
            resetScroll={false}
          >
            {view.label}
            {view.count !== undefined && (
              <span className="rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground tabular-nums">
                {formatCount(view.count)}
              </span>
            )}
          </ViewLink>
        ))}
        {saved.map((view) => (
          <div key={view.id} className="flex shrink-0 items-center">
            <ViewLink
              to="."
              search={{ pageSize, ...view.search, view: view.id } as never}
              selected={view === open}
              resetScroll={false}
            >
              <span className="max-w-48 truncate">{view.name}</span>
            </ViewLink>
            {view === open && <ViewMenu view={view} />}
          </div>
        ))}
      </nav>
    </div>
  )
}

/** A filter that is on, among those behind the "Thêm bộ lọc" button. */
export interface AppliedFilter {
  label: string
  value: string
  /** The search params to take away to switch it off. */
  params: ReadonlyArray<string>
}

/** A column of a list. People can hide all but the first, and put them in another order. */
export interface ListColumn<TRow, TSortKey extends string = never> extends Column<TRow, TSortKey> {
  header: string
  /** Hidden until the person asks for it. */
  startsHidden?: boolean
  /** What an exported file gets, instead of `cell`. A column can become several: `{ Tên: ..., SĐT: ... }`. */
  value: ((row: TRow) => Cell) | Record<string, (row: TRow) => Cell>
}

/** The day each row was made. `more` changes it. */
export const createdColumn = <TRow extends { createdAt: string }>(
  header: string,
  more?: Partial<ListColumn<TRow, 'createdAt'>>,
): ListColumn<TRow, 'createdAt'> => ({
  id: 'createdAt',
  header,
  sortKey: 'createdAt',
  sortFirst: 'desc',
  className: 'whitespace-nowrap text-muted-foreground',
  value: ({ createdAt }) => new Date(createdAt),
  cell: ({ createdAt }) => formatDate(createdAt),
  ...more,
})

interface ListToolbarProps<TRow> {
  /** The path of the list's route. Lets people save their filters and choose the columns. */
  list?: string
  columns?: ReadonlyArray<ListColumn<TRow, string>>
  /** Lets people who may export save the rows as a file, whose name starts with `name`. */
  file?: { name: string; rows: (query: QueryParams) => Promise<Page<TRow>> }
  /** The tabs that everyone has. Without any there are only the person's own, after one for all. */
  tabs?: { label: string; views: ReadonlyArray<ListView> }
  placeholder: string
  /**
   * The values of the filters in `children`: undefined or an empty list for those that aren't set.
   */
  filters?: ReadonlyArray<unknown>
  /** Filters that stay in view, without their labels. On a phone they're behind a button. */
  children?: ReactNode
  /** More filters than fit in one row: behind a button, and next to it the ones that are on. */
  more?: { fields: ReactNode; applied: ReadonlyArray<AppliedFilter> }
  /** The search params of the open one of `tabs`, which clearing the filters keeps. */
  view?: object
}

const allRows = {
  label: m.saved_filters(),
  views: [{ label: m.all(), search: {}, selected: true }],
}

export function ListToolbar<TRow extends { id: PropertyKey }>({
  list,
  columns,
  file,
  tabs,
  placeholder,
  filters = [],
  children,
  more,
  view,
}: ListToolbarProps<TRow>) {
  const { q = '' } = useSearch({ strict: false })
  const navigate = useNavigate()
  const phone = useIsPhone()
  const canExport = useCanExport()
  const saved = useSavedViews(list)
  const applied = more?.applied ?? []
  const active =
    applied.length +
    filters.filter((value) => (Array.isArray(value) ? value.length > 0 : value !== undefined))
      .length

  const row = (
    // One row: the placeholders and options say what the labels would. Screen readers still get them.
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2 [&>*>[data-slot=field-label]]:sr-only [&>form>*>[data-slot=field-label]]:sr-only">
      <SearchInput
        placeholder={placeholder}
        value={q}
        className="min-w-0 flex-1 md:max-w-64 md:basis-44"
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
      {phone && (children || more) ? (
        <FilterDrawer active={active} view={view}>
          {children}
          {more?.fields}
        </FilterDrawer>
      ) : (
        <>
          {children}
          {more && (
            <Popover>
              <PopoverTrigger>
                <PlusIcon />
                {m.add_filter()}
              </PopoverTrigger>
              <PopoverContent className="w-88 max-w-[calc(100vw-2rem)]">
                <PopoverTitle>{m.filters()}</PopoverTitle>
                <div className="grid gap-4">{more.fields}</div>
              </PopoverContent>
            </Popover>
          )}
          {applied.map((filter) => (
            <AppliedFilterLink key={filter.label} {...filter} />
          ))}
          {(q !== '' || active > 0) && <ClearFilters variant="ghost" view={view} />}
        </>
      )}
      {list && columns && (
        <div className="flex gap-2 md:order-last md:ml-auto">
          {file && canExport && <ExportButton list={list} columns={columns} {...file} />}
          <ColumnPicker list={list} columns={columns} />
        </div>
      )}
      {list && (children || more) && <SaveView list={list} filtered={q !== '' || active > 0} />}
    </div>
  )
  if (!tabs && saved.length === 0) return row
  return (
    <div className="space-y-3">
      <ListViews list={list} {...(tabs ?? allRows)} />
      {row}
    </div>
  )
}

function AppliedFilterLink({ label, value, params }: AppliedFilter) {
  return (
    <FilterChipLink
      to="."
      search={(prev) => ({
        ...prev,
        ...Object.fromEntries(params.map((param) => [param, undefined])),
        page: 1,
      })}
      selected={false}
      aria-label={m.remove_filter({ label, value })}
      className="gap-1.5"
      resetScroll={false}
    >
      <span className="text-muted-foreground">{label}:</span>
      {value}
      <CloseIcon className="size-3.5" />
    </FilterChipLink>
  )
}

interface FilterDrawerProps {
  active: number
  view?: object
  children: ReactNode
}

function FilterDrawer({ active, view, children }: FilterDrawerProps) {
  return (
    <Drawer>
      <DrawerTrigger>{active > 0 ? m.filters_count({ count: active }) : m.filters()}</DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent className="overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <DrawerTitle>{m.filters()}</DrawerTitle>
        <div className="grid gap-4">{children}</div>
        <div className="flex justify-end gap-2">
          {active > 0 && <ClearFilters variant="ghost" view={view} />}
          <DrawerClose {...buttonLook({ variant: 'primary' })}>{m.show_results()}</DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

/** The search params of every list that don't change which rows it has. */
const ownParams = new Set(['sort', 'dir', 'page', 'pageSize', 'view'])

/** Whether the list is searched or filtered, by more than what clearing the filters keeps. */
function useIsFiltered(kept: object = {}) {
  return Object.entries(useSearch({ strict: false })).some(
    ([param, value]) =>
      !ownParams.has(param) &&
      !(param in kept) &&
      (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== ''),
  )
}

/** Clears the filters but keeps how the list is sorted and paged. */
function ClearFilters({ variant, view }: { variant?: 'ghost'; view?: object }) {
  const { sort, dir, pageSize } = useSearch({ strict: false })
  return (
    <ButtonLink
      to="."
      search={{ sort, dir, pageSize, ...view } as never}
      variant={variant}
      resetScroll={false}
    >
      {m.clear_filters()}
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
      <span data-slot="field-label" className="text-[0.8125rem] font-medium">
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        className="flex min-h-control flex-wrap items-center gap-1.5"
      >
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
  /** The option that filters nothing. Say of what where the label isn't shown. */
  emptyLabel?: string
}

/** One choice out of several, where a row of chips would take too much room. */
export function SelectFilter<T extends string>({
  param,
  emptyLabel = m.all(),
  ...props
}: SelectFilterProps<T>) {
  const navigate = useNavigate()
  return (
    <ChoiceField
      {...props}
      emptyLabel={emptyLabel}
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

interface RecordFilterProps extends Omit<ComponentProps<typeof RecordField>, 'onValueChange'> {
  /** The search param, which gets the id. */
  param: string
}

/** One record out of a short list, such as a sales channel. */
export function RecordFilter({ param, ...props }: RecordFilterProps) {
  const navigate = useNavigate()
  return (
    <RecordField
      {...props}
      onValueChange={(id) =>
        void navigate({
          to: '.',
          search: (prev) => ({ ...prev, [param]: id ?? undefined, page: 1 }),
          resetScroll: false,
        })
      }
    />
  )
}

interface DateRangeFilterProps {
  label: string
  /** `YYYY-MM-DD`, up to and including the last day. */
  from: string | undefined
  to: string | undefined
}

/** For the search params `from` and `to`. */
export function DateRangeFilter({ label, from, to }: DateRangeFilterProps) {
  const navigate = useNavigate()
  return (
    <DateRangeField
      label={label}
      from={from}
      to={to}
      onChange={(range) =>
        void navigate({
          to: '.',
          search: (prev) => ({ ...prev, from: range?.[0], to: range?.[1], page: 1 }),
          resetScroll: false,
        })
      }
    />
  )
}

interface ListResultsProps<TRow, TSortKey extends string> {
  /** As for `ListToolbar`. */
  list: string
  data: Page<TRow>
  caption: string
  /** What its rows are. */
  noun?: Noun
  columns: ReadonlyArray<ListColumn<TRow, TSortKey>>
  sort: { sort: TSortKey; dir: SortDirection }
  selection?: Selection<TRow>
  peek?: Peek<TRow>
  /** A row above the others that adds them up, on every page. */
  summary?: TRow
  /** False for a list that is always whole, and has no page links. */
  paged?: boolean
  /** Shown when there are no rows, instead of the words that fit most lists. */
  empty?: ReactNode
  /** What clearing the filters keeps, as for `ListToolbar`. */
  view?: object
}

export function ListResults<TRow extends { id: Key }, TSortKey extends string>({
  list,
  data,
  caption,
  noun = m.noun_row,
  columns,
  sort,
  selection,
  peek,
  summary,
  paged = true,
  empty,
  view,
}: ListResultsProps<TRow, TSortKey>) {
  const navigate = useNavigate()
  const refreshing = useIsRefreshing()
  const { ordered, hidden } = useColumns(list, columns)
  const phone = useIsPhone()
  const filtered = useIsFiltered(view)

  // A bookmarked page number can outlive the data behind it.
  if (data.pageCount > 0 && data.page > data.pageCount) {
    return <Navigate to="." search={(prev) => ({ ...prev, page: data.pageCount })} replace />
  }

  if (data.items.length === 0) {
    if (empty) return empty
    if (!filtered) return <EmptyState title={m.no_noun_yet({ noun: noun({ count: 2 }) })} />
    return (
      <EmptyState
        title={m.no_noun_found({ noun: noun({ count: 2 }) })}
        description={m.nothing_matches_this_search()}
        action={<ClearFilters view={view} />}
      />
    )
  }

  return (
    <div className={cn('space-y-4 transition-opacity', refreshing && 'opacity-60')}>
      {phone && columns.some(({ sortKey }) => sortKey) && (
        <SortField columns={columns} sort={sort} />
      )}
      <DataTable
        caption={caption}
        columns={ordered.filter(({ id }) => !hidden.has(id))}
        summary={summary}
        rows={data.items}
        rowKey={(row) => row.id}
        sort={sort}
        selection={selection}
        peek={peek}
        renderSortLink={(next, props) => (
          <SortLink
            {...props}
            to="."
            search={(prev) => ({ ...prev, ...(next as object), page: 1 })}
          />
        )}
      />
      {paged && (
        <ListFooter
          result={data}
          noun={noun}
          onPageSizeChange={(pageSize) =>
            navigate({ to: '.', search: (prev) => ({ ...prev, pageSize, page: 1 }) })
          }
        />
      )}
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
    sortKey === undefined
      ? []
      : (['desc', 'asc'] as const).map((dir) => ({
          value: `${sortKey} ${dir}`,
          label: `${header}, ${dir === 'asc' ? m.ascending() : m.descending()}`,
        })),
  )
  return (
    <SelectField
      label={m.sort()}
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
