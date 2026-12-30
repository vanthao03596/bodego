import { Link, useNavigate } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { useEffect, useRef, useState } from 'react'

import { publicPath } from '../lib/addresses'
import { howManyFit } from '../lib/fit'
import { moneyOf } from '../lib/money'
import type { Shop } from '../lib/shop'
import { m } from '../paraglide/messages'
import type { Site } from '../server/env.server'
import { iconLook } from './button'
import { useCart } from './cart-provider'
import { BagIcon, ChevronIcon, CloseIcon, MenuIcon, SearchIcon } from './icons'
import { LanguageLinks, LanguageMenu } from './languages'
import { Progress } from './progress'

export function Header({ shop, site }: { shop: Shop; site: Site }) {
  const { cart, setOpen } = useCart()
  const [menu, setMenu] = useState(false)
  const freeFrom = Math.min(...shop.deliveries.map((way) => way.freeFrom ?? Infinity))
  const count = cart?.count ?? 0
  /** What was in the cart when the page loaded. */
  const [before] = useState(count)
  return (
    <>
      {Number.isFinite(freeFrom) && (
        <aside aria-label={m.layout_offer()} className="on-brand px-4 py-2 text-center text-sm">
          {m.layout_free_from({ amount: moneyOf(shop).formatMoney(freeFrom) })}
        </aside>
      )}
      <header className="sticky top-0 z-20 bg-background pt-[env(safe-area-inset-top,0px)]">
        <div className="shell grid h-14 grid-cols-[88px_minmax(0,1fr)_88px] items-center md:h-[4.5rem] md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-6">
          <div className="min-w-0">
            <Menu shop={shop} site={site} open={menu} setOpen={setMenu} />
            <nav aria-label={m.layout_categories()} className="hidden overflow-hidden lg:block">
              <Places shop={shop} onMore={() => setMenu(true)} />
            </nav>
          </div>
          <ShopName shop={shop} site={site} />
          <div className="-mr-2.5 flex justify-end">
            <Link to="/tim-kiem" aria-label={m.layout_search()} className={iconLook}>
              <SearchIcon />
            </Link>
            <LanguageMenu className="max-md:hidden" />
            <button
              type="button"
              aria-label={count > 0 ? m.layout_cart({ count }) : m.cart_title()}
              onClick={() => setOpen(true)}
              className={`${iconLook} relative`}
            >
              <BagIcon />
              {count > 0 && (
                <span
                  // Another number is a new element, which jumps a little: what was tapped is in here now.
                  key={count}
                  className={`absolute top-0.5 right-0.5 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 font-medium text-primary-foreground tabular-nums ${count === before ? '' : 'transition-[scale] duration-300 ease-out motion-safe:starting:scale-140'}`}
                >
                  {count}
                </span>
              )}
            </button>
          </div>
        </div>
        <Progress />
      </header>
    </>
  )
}

/** Leads home. */
export function ShopName(shop: BrandProps) {
  return (
    <Link to="/" className="flex min-h-11 min-w-0 items-center justify-center text-center">
      <Brand {...shop} />
    </Link>
  )
}

interface BrandProps {
  shop: Shop
  site: Site
}

/** The shop's logo, or else its name. */
function Brand({ shop, site }: BrandProps) {
  const { logo } = shop.look
  if (!logo) return <Name>{site.name}</Name>
  return (
    <img
      src={`/images/${logo.id}`}
      alt={site.name}
      // As high as the header allows. A wide one gets lower instead of being cut off.
      width={logo.width ?? undefined}
      height={logo.height ?? undefined}
      fetchPriority="high"
      className="h-10 w-auto max-w-full object-contain md:h-13 md:max-w-64"
    />
  )
}

/** Up to this many letters fit between the buttons of a phone's header, in the size of a logo. */
const SHORT = 16

/** A long name is smaller and takes two lines, so that all of it can be read. */
function Name({ children }: { children: string }) {
  const size =
    children.length > SHORT
      ? 'line-clamp-2 text-base leading-tight text-balance md:max-w-88 md:text-[1.375rem]'
      : 'truncate text-[1.3125rem] md:text-[1.625rem]'
  return <span className={`heading font-semibold ${size}`}>{children}</span>
}

const navLook =
  'flex h-11 items-center text-[0.9375rem] font-medium decoration-2 underline-offset-8 hover:underline data-[status=active]:underline'

/** The categories that fit beside the shop's name. "More" opens the menu, which has them all. */
function Places({ shop, onMore }: { shop: Shop; onMore: () => void }) {
  const list = useRef<HTMLUListElement>(null)
  const more = useRef<HTMLLIElement>(null)
  // Until they are measured, the row cuts off what doesn't fit.
  const [fits, setFits] = useState(Infinity)
  useEffect(() => {
    const row = list.current
    const last = more.current
    if (!row || !last) return undefined
    const measure = () => {
      const gap = Number.parseFloat(getComputedStyle(row).columnGap)
      const widthOf = (one: Element) => one.getBoundingClientRect().width + gap
      const places = [...row.children].filter((one) => one !== last)
      setFits(howManyFit(places.map(widthOf), widthOf(row), widthOf(last)))
    }
    const observer = new ResizeObserver(measure)
    // The row for the window, and what is in it for the font, which arrives later.
    for (const one of [row, ...row.children]) observer.observe(one)
    return () => observer.disconnect()
  }, [shop])

  const places = [
    ...shop.categories.map(({ slug, title }) => (
      <Link key={slug} to="/danh-muc/$slug" params={{ slug }} className={navLook}>
        {title}
      </Link>
    )),
    ...shop.collections.slice(0, 1).map(({ slug, title }) => (
      <Link key={`+${slug}`} to="/bo-suu-tap/$handle" params={{ handle: slug }} className={navLook}>
        {title}
      </Link>
    )),
  ]
  const all = fits >= places.length
  return (
    <ul ref={list} className="relative flex h-11 flex-wrap gap-x-7 overflow-hidden">
      {places.map((place, index) => (
        // What doesn't fit stays, to be measured, but nobody can tab to it.
        <li key={place.key} className={index < fits ? '' : 'invisible order-last'}>
          {place}
        </li>
      ))}
      <li ref={more} className={all ? 'invisible absolute' : ''}>
        <button type="button" aria-haspopup="dialog" onClick={onMore} className={navLook}>
          {m.layout_more()}
          <ChevronIcon width={16} height={16} className="ml-1" />
        </button>
      </li>
    </ul>
  )
}

interface MenuProps {
  shop: Shop
  site: Site
  open: boolean
  setOpen: (open: boolean) => void
}

function Menu({ shop, site, open, setOpen }: MenuProps) {
  const close = () => setOpen(false)
  const item =
    'flex min-h-control items-center border-b border-border py-2.5 text-lg leading-snug font-medium transition-opacity active:opacity-60'
  return (
    <Drawer open={open} onOpenChange={setOpen} side="left">
      <DrawerTrigger aria-label={m.layout_open_menu()} className={`${iconLook} -ml-2.5 lg:hidden`}>
        <MenuIcon />
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" className="outline-none">
        <div className="flex items-center justify-between gap-3 px-4 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-1">
          <DrawerTitle className="flex min-w-0">
            <Brand shop={shop} site={site} />
          </DrawerTitle>
          <DrawerClose aria-label={m.layout_close_menu()} className={`${iconLook} -mr-2.5`}>
            <CloseIcon />
          </DrawerClose>
        </div>
        <nav
          aria-label={m.layout_menu()}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8"
        >
          <ul>
            <li>
              <Link to="/san-pham" onClick={close} className={item}>
                {m.all_products()}
              </Link>
            </li>
            {shop.categories.map((place) => (
              <li key={place.slug}>
                <Link
                  to="/danh-muc/$slug"
                  params={{ slug: place.slug }}
                  onClick={close}
                  className={item}
                >
                  {place.title}
                </Link>
              </li>
            ))}
            {shop.collections.map((place) => (
              <li key={place.slug}>
                <Link
                  to="/bo-suu-tap/$handle"
                  params={{ handle: place.slug }}
                  onClick={close}
                  className={item}
                >
                  {place.title}
                </Link>
              </li>
            ))}
            <li>
              <Link to="/tra-cuu-don" onClick={close} className={`${item} font-normal`}>
                {m.track_order()}
              </Link>
            </li>
            {site.zalo && (
              <li>
                <a href={site.zalo} className={`${item} font-normal`}>
                  {m.chat_on_zalo()}
                </a>
              </li>
            )}
          </ul>
        </nav>
        <LanguageLinks className="border-t border-border px-4 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))]" />
      </DrawerContent>
    </Drawer>
  )
}

export function SearchForm({
  className = '',
  initial = '',
  focus,
}: {
  className?: string
  initial?: string
  focus?: boolean
}) {
  const navigate = useNavigate()
  return (
    <search className={className}>
      {/* Without JavaScript this is an ordinary form that opens the same page. */}
      <form
        action={publicPath('/tim-kiem')}
        className="flex h-control w-full items-center gap-2.5 rounded-button border border-input bg-background pl-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
        onSubmit={(event) => {
          event.preventDefault()
          const q = new FormData(event.currentTarget).get('q')
          if (typeof q === 'string' && q.trim())
            void navigate({ to: '/tim-kiem', search: { q: q.trim() } })
        }}
      >
        <SearchIcon width={18} height={18} className="shrink-0" />
        <input
          key={initial}
          name="q"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={m.layout_search()}
          placeholder={m.layout_search()}
          defaultValue={initial}
          maxLength={100}
          // The search page has nothing else to do.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={focus}
          className="size-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </form>
    </search>
  )
}
