import { Link, useHydrated, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@ui-sdk/react/accordion'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@ui-sdk/react/select'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

import {
  PAGE_SIZE,
  askedSearch,
  maxPages,
  readChoices,
  searchedColors,
  writeChoices,
} from '../lib/listing-search'
import type { Choice, ListingSearch, Sort } from '../lib/listing-search'
import { choiceText, valueText } from '../lib/facets'
import type { Facet, Listing as Products, Place } from '../lib/shop'
import { m } from '../paraglide/messages'
import { Bar } from './bar'
import { Button, ButtonLink, buttonLook, iconLook } from './button'
import { CloseIcon, FilterIcon } from './icons'
import { CardSkeleton, Dot, ProductCard, cardGrid, narrowCardGrid } from './product-card'
import { useSheetSide } from './use-sheet-side'

const pill =
  'inline-flex h-11 shrink-0 items-center rounded-button px-4.5 text-[0.9375rem] font-medium whitespace-nowrap pressable'

interface ListingProps {
  title: ReactNode
  /** Undefined while they are on their way. Then it's the same page with bars in their place. */
  products?: Products
  search: ListingSearch
  /** What the customer searched for. */
  query?: string
  /** The categories to switch between. */
  places?: Array<Place>
  children?: ReactNode
}

/** Products to narrow down and sort. Everything chosen is in the address, so it can be shared. */
export function Listing({ title, products, search, query, places, children }: ListingProps) {
  const navigate = useNavigate()
  const loading = useRouterState({ select: (state) => state.isLoading })
  // What was tapped last shows at once, while its products are still on their way.
  const loc = useRouterState({ select: (state) => askedSearch(state, search).loc })
  const sap = useRouterState({ select: (state) => askedSearch(state, search).sap })
  const choices = readChoices(loc)
  const usual = query ? 'best' : 'ban-chay'
  const names = query ? { best: m.listing_sort_best, ...sortNames } : sortNames
  const change = (next: Partial<ListingSearch>) =>
    navigate({
      to: '.',
      search: (old) => ({ ...old, ...next, trang: undefined }),
      replace: true,
      resetScroll: false,
    })
  const choose = (next: Array<Choice>) => change({ loc: writeChoices(next) })
  const toggle = (choice: Choice) => {
    const others = choices.filter((one) => !same(one, choice))
    return choose(others.length < choices.length ? others : [...choices, choice])
  }
  const pending = !products
  const { items, total, facets: all } = products ?? nothing
  const facets = all.filter(({ useful }) => useful)
  const colors = all.filter(({ display }) => display === 'color' || display === 'image')
  // Of the products that are shown, and not of the ones that are on their way.
  const chosenColors = readChoices(search.loc)
    .filter((choice) => colors.some(({ name }) => name === choice.name))
    .map(({ value }) => value)
  const shownColors =
    query && chosenColors.length === 0
      ? searchedColors(
          query,
          colors.flatMap(({ values }) => values),
        )
      : chosenColors
  const filters = pending ? (
    <FiltersSkeleton />
  ) : (
    <Filters facets={facets} choices={choices} onToggle={toggle} />
  )
  // Nearly every list has some.
  const filtered = pending || facets.length > 0
  const left = total - items.length
  // Nothing to sort or to narrow down.
  const none = !pending && total === 0 && choices.length === 0
  const count = pending ? <Bar className="w-24" /> : m.products({ count: total })

  return (
    <main className="shell flex flex-col gap-4 pt-5 pb-14 md:gap-6 md:pt-8 md:pb-16">
      <h1 className="text-[2.125rem] md:text-[clamp(2.75rem,4.2vw,3.5rem)]">{title}</h1>
      {children}
      <div className="flex min-w-0 flex-col gap-4 md:flex-row md:flex-wrap md:items-center md:justify-between">
        {places && places.length > 1 && <Places places={places} />}
        <div
          inert={pending}
          className={`items-center justify-between gap-6 border-y border-border py-1 md:ml-auto md:border-0 md:py-0 ${none ? 'hidden' : 'flex'}`}
        >
          {filtered && (
            <FilterDrawer total={total} count={choices.length} loading={loading}>
              {filters}
            </FilterDrawer>
          )}
          <p role="status" className="hidden text-sm text-muted-foreground md:block">
            {count}
          </p>
          <Select
            items={Object.entries(names).map(([value, label]) => ({ value, label: label() }))}
            value={sap ?? usual}
            onValueChange={(next) => change({ sap: next === usual ? undefined : (next as Sort) })}
          >
            <SelectTrigger
              aria-label={m.listing_sort()}
              className="ml-auto h-11 w-auto min-w-0 gap-2 border-0 bg-transparent px-0 text-[0.9375rem] font-medium"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" />
          </Select>
        </div>
      </div>
      <div
        inert={pending}
        className={
          filtered
            ? 'md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-8 lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:gap-10'
            : ''
        }
      >
        {filtered && (
          <aside aria-label={m.listing_filters()} className="hidden md:block">
            {filters}
          </aside>
        )}
        <div className="flex min-w-0 flex-col gap-4">
          {!pending && choices.length > 0 && (
            <ul className="flex flex-wrap items-center gap-2">
              {choices.map((choice) => (
                <li key={`${choice.name}:${choice.value}`}>
                  <button
                    type="button"
                    aria-label={m.listing_remove_filter({
                      choice: choiceText(all, choice),
                    })}
                    onClick={() => toggle(choice)}
                    className="inline-flex h-11 pressable items-center gap-2 rounded-button bg-primary-subtle px-4 text-sm font-medium"
                  >
                    {choiceText(all, choice)}
                    <CloseIcon width={16} height={16} />
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => choose([])}
                  className="h-11 pressable px-2 text-sm font-medium text-primary"
                >
                  {m.listing_clear_filters()}
                </button>
              </li>
            </ul>
          )}
          {!none && <p className="text-sm text-muted-foreground md:hidden">{count}</p>}
          <h2 className="sr-only">{m.listing_heading()}</h2>
          {pending || items.length > 0 ? (
            <ul
              className={`${filtered ? narrowCardGrid : cardGrid} transition-opacity data-loading:opacity-60`}
              data-loading={(loading && !pending) || undefined}
            >
              {pending &&
                Array.from({ length: PLACES }, (_, index) => (
                  <li key={index}>
                    <CardSkeleton />
                  </li>
                ))}
              {items.map((product, index) => (
                <li key={product.id}>
                  <ProductCard
                    // Another filter or search counts for more than what was tapped before.
                    key={shownColors.join('~')}
                    product={product}
                    first={index < 2}
                    colors={shownColors}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-4 py-8">
              <p role="status">{m.listing_nothing()}</p>
              {readChoices(search.loc).length > 0 ? (
                <Button look="outline" onClick={() => choose([])}>
                  {m.listing_clear_filters()}
                </Button>
              ) : (
                <ButtonLink look="outline" to="/san-pham">
                  {m.see_all_products()}
                </ButtonLink>
              )}
            </div>
          )}
          {left > 0 && search.trang === maxPages && (
            <p className="mt-4 text-center text-muted-foreground">
              {m.listing_narrow_down({ count: left })}
            </p>
          )}
          {left > 0 && search.trang !== maxPages && (
            <Link
              to="."
              search={(old) => ({ ...old, trang: (search.trang ?? 1) + 1 })}
              replace
              resetScroll={false}
              className={buttonLook('outline', 'mt-4 self-center')}
            >
              {m.listing_more({ count: Math.min(left, PAGE_SIZE) })}
            </Link>
          )}
        </div>
      </div>
    </main>
  )
}

const nothing: Pick<Products, 'items' | 'total' | 'facets'> = { items: [], total: 0, facets: [] }

/** How many cards fill a screen until the products have arrived. */
const PLACES = 6

/** How far the row of categories was swiped. The next page has a row of its own, which stays there. */
let scrolled = 0

/** The categories to switch between. */
function Places({ places }: { places: Array<Place> }) {
  const row = useRef<HTMLUListElement>(null)
  /** Whether it came with the first page. That is on the screen already, where nothing should move. */
  const served = useRef(!useHydrated())
  useLayoutEffect(() => {
    const list = row.current
    if (!list || served.current) return
    list.scrollLeft = scrolled
    const here = list.querySelector<HTMLElement>('[data-status="active"]')
    if (!here) return
    const end = here.offsetLeft + here.offsetWidth
    if (here.offsetLeft < list.scrollLeft || end > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = here.offsetLeft - Number.parseFloat(getComputedStyle(list).paddingLeft)
    }
  }, [])
  return (
    <nav aria-label={m.listing_categories()} className="min-w-0">
      <ul
        ref={row}
        onScroll={(event) => {
          scrolled = event.currentTarget.scrollLeft
        }}
        className="strip gap-2 md:mx-0 md:flex-wrap md:px-0"
      >
        <li className="shrink-0">
          <Link
            to="/san-pham"
            activeOptions={{ exact: true, includeSearch: false }}
            className={pill}
            activeProps={{ className: 'bg-ink text-white' }}
            inactiveProps={{ className: 'bg-tile hover:bg-border' }}
          >
            {m.listing_all()}
          </Link>
        </li>
        {places.map((place) => (
          <li key={place.slug} className="shrink-0">
            <Link
              to="/danh-muc/$slug"
              params={{ slug: place.slug }}
              activeOptions={{ includeSearch: false }}
              className={pill}
              activeProps={{ className: 'bg-ink text-white' }}
              inactiveProps={{ className: 'bg-tile hover:bg-border' }}
            >
              {place.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const sortNames: Record<Sort, () => string> = {
  'ban-chay': m.listing_sort_popular,
  moi: m.listing_sort_newest,
  'gia-tang': m.listing_sort_price,
  'gia-giam': m.listing_sort_price_desc,
}

const same = (a: Choice, b: Choice) => a.name === b.name && a.value === b.value

interface FiltersProps {
  facets: Array<Facet>
  choices: Array<Choice>
  onToggle: (choice: Choice) => void
}

/** How many of the specs are open at first. Their names say enough about the others. */
const OPEN = 2

function Filters({ facets, choices, onToggle }: FiltersProps) {
  const options = facets.filter(({ spec }) => !spec)
  const specs = facets.filter(({ spec }) => spec)
  const isChosen = (name: string) => choices.some((choice) => choice.name === name)
  const names = specs.map(({ name }) => name)
  return (
    <div className="flex flex-col">
      {options.map((facet) => (
        <fieldset key={facet.name} className="border-t border-border pt-4 pb-3">
          <legend className="float-left mb-1.5 w-full font-medium">{facet.label}</legend>
          <FacetValues facet={facet} choices={choices} onToggle={onToggle} />
        </fieldset>
      ))}
      {specs.length > 0 && (
        <Accordion
          // Another category has other specs.
          key={names.join()}
          multiple
          className="border-0"
          defaultValue={names.filter((name, index) => index < OPEN || isChosen(name))}
        >
          {specs.map((facet) => (
            <AccordionItem
              key={facet.name}
              value={facet.name}
              className="border-0 border-t border-border"
            >
              <AccordionHeader aria-level={3}>
                <AccordionTrigger className="min-h-13 text-base font-medium">
                  {facet.label}
                </AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel>
                <div role="group" aria-label={facet.label} className="pb-3">
                  <FacetValues facet={facet} choices={choices} onToggle={onToggle} />
                </div>
              </AccordionPanel>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </div>
  )
}

/** Keeps the place of the filters. */
function FiltersSkeleton() {
  return (
    <div className="flex flex-col">
      {['w-10', 'w-16', 'w-14'].map((name) => (
        <div key={name} className="border-t border-border pt-4 pb-3">
          <p className="mb-1.5 font-medium">
            <Bar className={name} />
          </p>
          {['w-20', 'w-14', 'w-24'].map((value) => (
            <p
              key={value}
              className="flex min-h-11 items-center gap-2.5 text-[0.9375rem] md:min-h-10"
            >
              <Bar className="size-[1.125rem]" />
              <Bar className={value} />
            </p>
          ))}
        </div>
      ))}
    </div>
  )
}

function FacetValues({
  facet,
  choices,
  onToggle,
}: Omit<FiltersProps, 'facets'> & { facet: Facet }) {
  const texts = facet.values.map((value) => valueText(facet, value.name))
  const short = texts.every((text) => text.length <= 4)
  return (
    <ul className={`clear-both ${short ? 'grid grid-cols-2' : ''}`}>
      {facet.values.map((value, index) => {
        const choice = { name: facet.name, value: value.name }
        return (
          <li key={value.name}>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[0.9375rem] text-foreground md:min-h-10">
              <Checkbox
                checked={choices.some((one) => same(one, choice))}
                onCheckedChange={() => onToggle(choice)}
                className="mt-0 size-[1.125rem] rounded-[0.25rem]"
              >
                <CheckboxIndicator />
              </Checkbox>
              {facet.display === 'color' && <Dot color={value} className="size-[1.125rem]" />}
              <span className="min-w-0">{texts[index]}</span>
            </label>
          </li>
        )
      })}
    </ul>
  )
}

function FilterDrawer({
  total,
  count,
  loading,
  children,
}: {
  total: number
  count: number
  loading: boolean
  children: ReactNode
}) {
  const side = useSheetSide('right')
  return (
    <Drawer side={side}>
      <DrawerTrigger className="inline-flex h-11 pressable items-center gap-2.5 border-0 bg-transparent px-0 text-[0.9375rem] font-medium md:hidden">
        <FilterIcon width={20} height={20} />
        {count > 0 ? m.listing_open_filters_count({ count }) : m.listing_open_filters()}
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" className="outline-none">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <DrawerTitle className="heading text-2xl">{m.listing_filters()}</DrawerTitle>
          <DrawerClose aria-label={m.listing_close_filters()} className={`${iconLook} -mr-2.5`}>
            <CloseIcon />
          </DrawerClose>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5">
          {children}
        </div>
        <div className="border-t border-border px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <DrawerClose className={buttonLook('solid', 'w-full')}>
            <span
              className="transition-opacity data-loading:opacity-60"
              data-loading={loading || undefined}
            >
              {total > 0 ? m.listing_show({ count: total }) : m.listing_show_none()}
            </span>
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
