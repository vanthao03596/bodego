import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { CartDrawer } from '../components/cart-drawer'
import { CartProvider } from '../components/cart-provider'
import { CompareBar } from '../components/compare'
import { Footer } from '../components/footer'
import { Header } from '../components/header'
import { useNextPage } from '../components/next-page'
import { shopLanguage } from '../lib/language'
import { lookStyles } from '../lib/look'
import { m } from '../paraglide/messages'
import { getLocale } from '../paraglide/runtime'
import { getCart } from '../shop/cart.functions'
import { getShop } from '../shop/shop.functions'
import styles from '../styles.css?url'

export const Route = createRootRoute({
  loader: async () => {
    const [about, cart] = await Promise.all([getShop(), getCart()])
    return { ...about, cart }
  },
  // The menu hardly changes, and `CartProvider` keeps the cart from here on.
  staleTime: Infinity,
  head: ({ loaderData, matches }) => {
    const site = loaderData?.site
    const look = loaderData?.shop.look
    const routes: Array<string> = matches.map(({ routeId }) => routeId)
    // The preview has the look that staff are trying.
    const own = look && !routes.includes('/xem-truoc') && lookStyles(look)
    return {
      meta: [
        { charSet: 'utf-8' },
        {
          name: 'viewport',
          content:
            'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content',
        },
        { name: 'theme-color', content: look?.groundColor },
        { title: site?.name },
        ...(site?.description
          ? [
              { name: 'description', content: site.description },
              { property: 'og:description', content: site.description },
            ]
          : []),
        { property: 'og:site_name', content: site?.name },
        { property: 'og:locale', content: `${getLocale()}_${loaderData?.shop.country ?? 'VN'}` },
      ],
      links: [{ rel: 'stylesheet', href: styles }],
      styles: own ? [{ children: own }] : [],
    }
  },
  shellComponent: Document,
  component: Layout,
})

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang={getLocale()} data-shop-language={shopLanguage()}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function Layout() {
  const { shop, site, cart } = Route.useLoaderData()
  const { path, skeleton } = useNextPage()
  // It brings a header and a footer of its own.
  if (path === '/xem-truoc') {
    return (
      <CartProvider initial={null}>
        <Outlet />
      </CartProvider>
    )
  }
  // While ordering, nothing else asks for attention.
  const ordering = path === '/dat-hang'
  return (
    <CartProvider initial={cart}>
      <div className="flex min-h-dvh flex-col">
        <a
          href="#noi-dung"
          className="sr-only z-50 bg-background p-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {m.layout_skip()}
        </a>
        {!ordering && <Header shop={shop} site={site} />}
        <div id="noi-dung" className="flex flex-1 flex-col">
          {/* Underneath, the page before stays as it was, for who goes back. */}
          <div className={skeleton ? 'hidden' : 'contents'}>
            <Outlet />
          </div>
          {skeleton}
          <p role="status" className="sr-only">
            {skeleton && m.layout_loading()}
          </p>
        </div>
        <CompareBar path={path} />
        {!ordering && <Footer site={site} pages={shop.pages} />}
      </div>
      <CartDrawer />
    </CartProvider>
  )
}
