import { createFileRoute } from '@tanstack/react-router'

import { publicPath } from '../lib/addresses'
import { listingSchema, shopSchema } from '../lib/shop'
import { api } from '../server/api.server'
import { readSite } from '../server/env.server'

/** Every page that search engines should find. */
export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async () => {
        const { url } = readSite()
        if (!url) return new Response(null, { status: 404 })
        const [shop, products] = await Promise.all([
          api('/shop', shopSchema),
          api('/products?sort=newest&pageSize=960', listingSchema),
        ])
        const paths = [
          '/',
          '/san-pham',
          ...shop.categories.map(({ slug }) => `/danh-muc/${slug}`),
          ...shop.collections.map(({ slug }) => `/bo-suu-tap/${slug}`),
          ...products.items.map(({ handle }) => `/san-pham/${handle}`),
        ]
        const pages = paths
          .map((path) => `<url><loc>${url}${encodeURI(publicPath(path))}</loc></url>`)
          .join('')
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages}</urlset>`,
          { headers: { 'content-type': 'application/xml' } },
        )
      },
    },
  },
})
