import { createFileRoute } from '@tanstack/react-router'

import { publicPath } from '../lib/addresses'
import { listingSchema, pageLinksSchema, shopSchema } from '../lib/shop'
import { locales } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'
import { api } from '../server/api.server'
import { readSite } from '../server/env.server'

/** Every page that search engines should find, in every language, each with where to find the others. */
export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async () => {
        const { url } = readSite()
        if (!url) return new Response(null, { status: 404 })
        const [shop, pages, products] = await Promise.all([
          api('/shop', shopSchema),
          api('/pages', pageLinksSchema),
          api('/products?sort=newest&pageSize=960', listingSchema),
        ])
        const paths = [
          '/',
          '/san-pham',
          ...shop.categories.map(({ slug }) => `/danh-muc/${slug}`),
          ...shop.collections.map(({ slug }) => `/bo-suu-tap/${slug}`),
          ...pages.map(({ handle }) => `/trang/${handle}`),
          ...products.items.map(({ handle }) => `/san-pham/${handle}`),
        ]
        const at = (path: string, language: Locale) => url + encodeURI(publicPath(path, language))
        const urls = paths
          .flatMap((path) => {
            const links = locales
              .map(
                (one) => `<xhtml:link rel="alternate" hreflang="${one}" href="${at(path, one)}"/>`,
              )
              .join('')
            return locales.map((one) => `<url><loc>${at(path, one)}</loc>${links}</url>`)
          })
          .join('')
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>`,
          { headers: { 'content-type': 'application/xml' } },
        )
      },
    },
  },
})
