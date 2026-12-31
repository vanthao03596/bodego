import { createFileRoute } from '@tanstack/react-router'

import { handlesSchema, pageLinksSchema, shopSchema } from '../lib/shop'
import { sitemap } from '../lib/sitemap'
import { api } from '../server/api.server'
import { readSite } from '../server/env.server'

/** Every page that search engines should find. */
export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { url } = readSite()
        if (!url) return new Response(null, { status: 404 })
        const [shop, pages, handles] = await Promise.all([
          api('/shop', shopSchema),
          api('/pages', pageLinksSchema),
          api('/handles', handlesSchema),
        ])
        const paths = [
          '/',
          '/san-pham',
          ...shop.categories.map(({ slug }) => `/danh-muc/${slug}`),
          ...shop.collections.map(({ slug }) => `/bo-suu-tap/${slug}`),
          ...pages.map(({ handle }) => `/trang/${handle}`),
        ]
        const file = new URL(request.url).searchParams.get('file')
        const xml = sitemap(url, paths, handles, file === null ? undefined : Number(file))
        if (!xml) return new Response(null, { status: 404 })
        return new Response(xml, { headers: { 'content-type': 'application/xml' } })
      },
    },
  },
})
