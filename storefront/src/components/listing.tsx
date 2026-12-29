import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@ui-sdk/react/accordion'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@ui-sdk/react/select'
import { Toggle } from '@ui-sdk/react/toggle'
import type { ReactNode } from 'react'

import { PAGE_SIZE, askedSearch, readChoices, writeChoices } from '../lib/listing-search'
import type { Choice, ListingSearch, Sort } from '../lib/listing-search'
import { choiceText, valueText } from '../lib/facets'
import type { Facet, Listing as Products, Place } from '../lib/shop'
import { m } from '../paraglide/messages'
import { Button, ButtonLink, buttonLook, iconLook } from './button'
import { CloseIcon, FilterIcon } from './icons'
import { Dot, ProductCard, cardGrid } from './product-card'
import { useSheetSide } from './use-sheet-side'

const pill =
  'inline-flex whitespace-nowrap h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-gray-400 bg-background px-3.5 text-base font-semibold transition-colors hover:border-ink'
const chosen = 'border-ink bg-ink text-white'

interface ListingProps {
  title: string
  products: Products
  search: ListingSearch
  /** The categories to switch between. */
  places?: Array<Place>
  children?: ReactNode
}

/** Products to narrow down and sort. Everything chosen is in the address, so it can be shared. */
export function Listing({ title, products, search, places, children }: ListingProps) {
  const navigate = useNavigate()
  const loading = useRouterState({ select: (state) => state.isLoading })
  // What was tapped last shows at once, while its products are still on their way.
  const loc = useRouterState({ select: (state) => askedSearch(state, search).loc })
  const sap = useRouterState({ select: (state) => askedSearch(state, search).sap })
  const choices = readChoices(loc)
  const choose = (next: Array<Choice>) =>
    navigate({
      to: '.',
      search: (old) => ({ ...old, loc: writeChoices(next), trang: undefined }),
      replace: true,
      resetScroll: false,
    })
  const toggle = (choice: Choice) => {
    const others = choices.filter((one) => !same(one, choice))
    return choose(others.length < choices.length ? others : [...choices, choice])
  }
  const facets = products.facets.filter(({ useful }) => useful)
  const filters = <Filters facets={facets} choices={choices} onToggle={toggle} />
  const left = products.total - products.items.length

  return (
    <main className="shell flex flex-col gap-4 pt-6 pb-14 md:gap-5 md:pt-8">
      <h1 className="text-3xl font-extrabold md:text-4xl">{title}</h1>
      {children}
      {places && places.length > 1 && (
        <nav aria-label={m.listing_categories()}>
          <ul className="strip gap-2 py-0.5">
            <li className="shrink-0">
              <Link
                to="/san-pham"
                activeOptions={{ exact: true, includeSearch: false }}
                className={pill}
                activeProps={{ className: chosen }}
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
                  activeProps={{ className: chosen }}
                >
                  {place.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div
        className={facets.length > 0 ? 'md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-8' : ''}
      >
        {facets.length > 0 && (
          <aside aria-label={m.listing_filters()} className="hidden flex-col gap-7 pt-3 md:flex">
            {filters}
          </aside>
        )}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {facets.length > 0 && (
              <FilterDrawer total={products.total} count={choices.length} loading={loading}>
                {filters}
              </FilterDrawer>
            )}
            <p role="status" className="hidden flex-1 text-sm text-muted-foreground md:block">
              {m.products({ count: products.total })}
            </p>
            <div className="min-w-0 flex-auto md:w-56 md:flex-none">
              <Select
                items={Object.entries(sortNames).map(([value, label]) => ({
                  value,
                  label: label(),
                }))}
                value={sap ?? 'ban-chay'}
                onValueChange={(next) =>
                  navigate({
                    to: '.',
                    search: (old) => ({
                      ...old,
                      sap: next === 'ban-chay' ? undefined : (next as Sort),
                      trang: undefined,
                    }),
                    replace: true,
                    resetScroll: false,
                  })
                }
              >
                <SelectTrigger aria-label={m.listing_sort()} className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent />
              </Select>
            </div>
          </div>
          {choices.length > 0 && (
            <ul className="flex flex-wrap items-center gap-2">
              {choices.map((choice) => (
                <li key={`${choice.name}:${choice.value}`}>
                  <button
                    type="button"
                    aria-label={m.listing_remove_filter({
                      choice: choiceText(products.facets, choice),
                    })}
                    onClick={() => toggle(choice)}
                    className="inline-flex h-11 items-center gap-2 rounded-md bg-primary-subtle px-3 text-sm font-semibold"
                  >
                    {choiceText(products.facets, choice)}
                    <CloseIcon width={16} height={16} />
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => choose([])}
                  className="h-11 px-2 text-sm font-semibold text-primary"
                >
                  {m.listing_clear_filters()}
                </button>
              </li>
            </ul>
          )}
          <p className="text-sm text-muted-foreground md:hidden">
            {m.products({ count: products.total })}
          </p>
          <h2 className="sr-only">{m.listing_heading()}</h2>
          {products.items.length > 0 ? (
            <ul
              className={`${cardGrid} transition-opacity data-loading:opacity-60`}
              data-loading={loading || undefined}
            >
              {products.items.map((product, index) => (
                <li key={product.id}>
                  <ProductCard product={product} first={index < 2} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-4 py-8">
              <p>{m.listing_nothing()}</p>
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
          {left > 0 && (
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
    <>
      {options.map((facet) => (
        <fieldset key={facet.name}>
          <legend className="mb-2.5 font-semibold">{facet.label}</legend>
          <FacetValues facet={facet} choices={choices} onToggle={onToggle} />
        </fieldset>
      ))}
      {specs.length > 0 && (
        <Accordion
          // Another category has other specs.
          key={names.join()}
          multiple
          defaultValue={names.filter((name, index) => index < OPEN || isChosen(name))}
        >
          {specs.map((facet) => (
            <AccordionItem key={facet.name} value={facet.name}>
              <AccordionHeader aria-level={3}>
                <AccordionTrigger className="min-h-13 text-base font-semibold">
                  {facet.label}
                </AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel className="pb-4">
                <div role="group" aria-label={facet.label}>
                  <FacetValues facet={facet} choices={choices} onToggle={onToggle} />
                </div>
              </AccordionPanel>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </>
  )
}

function FacetValues({
  facet,
  choices,
  onToggle,
}: Omit<FiltersProps, 'facets'> & { facet: Facet }) {
  return (
    <div className="flex flex-wrap gap-2">
      {facet.values.map((value) => {
        const choice = { name: facet.name, value: value.name }
        return (
          <Toggle
            key={value.name}
            pressed={choices.some((one) => same(one, choice))}
            onPressedChange={() => onToggle(choice)}
            className={`${pill} data-pressed:border-ink data-pressed:bg-ink data-pressed:text-white`}
          >
            {facet.display === 'color' && <Dot color={value} className="size-4 border-black/30" />}
            {valueText(facet, value.name)}
          </Toggle>
        )
      })}
    </div>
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
      <DrawerTrigger className={buttonLook('outline', 'flex-1 md:hidden')}>
        <FilterIcon width={20} height={20} />
        {count > 0 ? m.listing_open_filters_count({ count }) : m.listing_open_filters()}
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" className="outline-none">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <DrawerTitle className="text-xl font-extrabold">{m.listing_filters()}</DrawerTitle>
          <DrawerClose aria-label={m.listing_close_filters()} className={`${iconLook} -mr-2.5`}>
            <CloseIcon />
          </DrawerClose>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 pb-5">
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
