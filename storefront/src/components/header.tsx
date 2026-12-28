import { Link, useNavigate } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { useState } from 'react'

import { publicPath } from '../lib/addresses'
import { moneyOf } from '../lib/money'
import type { Shop } from '../lib/shop'
import { m } from '../messages'
import type { Site } from '../server/env.server'
import { iconLook } from './button'
import { useCart } from './cart-provider'
import { BagIcon, CloseIcon, MenuIcon, SearchIcon } from './icons'

export function Header({ shop, site }: { shop: Shop; site: Site }) {
  const { cart, setOpen } = useCart()
  const freeFrom = Math.min(...shop.deliveries.map((way) => way.freeFrom ?? Infinity))
  const count = cart?.count ?? 0
  return (
    <>
      {Number.isFinite(freeFrom) && (
        <aside
          aria-label={m.layout.offer}
          className="bg-ink px-4 py-2 text-center text-sm text-white"
        >
          {m.layout.freeFrom(moneyOf(shop).formatMoney(freeFrom))}
        </aside>
      )}
      <header className="sticky top-0 z-20 border-b border-border bg-background pt-[env(safe-area-inset-top,0px)]">
        <div className="shell grid h-14 grid-cols-[88px_minmax(0,1fr)_88px] items-center md:flex md:h-[4.5rem] md:gap-8">
          <div className="-ml-2.5 md:hidden">
            <Menu shop={shop} site={site} />
          </div>
          <Link
            to="/"
            className="truncate text-center text-lg font-extrabold tracking-wide md:shrink-0 md:text-xl"
          >
            {site.name}
          </Link>
          <nav
            aria-label={m.layout.categories}
            className="hidden min-w-0 flex-1 overflow-hidden md:block"
          >
            <ul className="flex h-11 flex-wrap gap-x-6 overflow-hidden">
              {shop.categories.map((place) => (
                <li key={place.slug}>
                  <Link to="/danh-muc/$slug" params={{ slug: place.slug }} className={navLook}>
                    {place.title}
                  </Link>
                </li>
              ))}
              {shop.collections.slice(0, 1).map((place) => (
                <li key={place.slug}>
                  <Link
                    to="/bo-suu-tap/$handle"
                    params={{ handle: place.slug }}
                    className={navLook}
                  >
                    {place.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <SearchForm className="hidden w-60 md:flex" />
          <div className="-mr-2.5 flex justify-end">
            <Link to="/tim-kiem" aria-label={m.layout.search} className={`${iconLook} md:hidden`}>
              <SearchIcon />
            </Link>
            <button
              type="button"
              aria-label={m.layout.cart(count)}
              onClick={() => setOpen(true)}
              className={`${iconLook} relative`}
            >
              <BagIcon />
              {count > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 font-semibold text-primary-foreground tabular-nums">
                  {count}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>
    </>
  )
}

const navLook =
  'flex h-11 items-center border-b-2 border-transparent font-semibold hover:text-primary data-[status=active]:border-primary'

function Menu({ shop, site }: { shop: Shop; site: Site }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const item = 'flex min-h-control items-center border-b border-border text-lg font-semibold'
  return (
    <Drawer open={open} onOpenChange={setOpen} side="left">
      <DrawerTrigger aria-label={m.layout.openMenu} className={iconLook}>
        <MenuIcon />
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" className="outline-none">
        <div className="flex items-center justify-between px-4 pt-[calc(0.5rem+env(safe-area-inset-top,0px))]">
          <DrawerTitle className="text-lg font-extrabold">{site.name}</DrawerTitle>
          <DrawerClose aria-label={m.layout.closeMenu} className={`${iconLook} -mr-2.5`}>
            <CloseIcon />
          </DrawerClose>
        </div>
        <nav
          aria-label={m.layout.menu}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8"
        >
          <ul>
            <li>
              <Link to="/san-pham" onClick={close} className={item}>
                {m.allProducts}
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
                {m.trackOrder}
              </Link>
            </li>
            {site.zalo && (
              <li>
                <a href={site.zalo} className={`${item} font-normal`}>
                  {m.chatOnZalo}
                </a>
              </li>
            )}
          </ul>
        </nav>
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
        className="flex h-11 w-full items-center gap-2 rounded-md border border-gray-400 pl-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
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
          aria-label={m.layout.search}
          placeholder={m.layout.search}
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
