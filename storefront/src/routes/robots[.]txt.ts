import { createFileRoute } from '@tanstack/react-router'

import { publicPath } from '../lib/addresses'
import { readSite } from '../server/env.server'

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: () => {
        const { url } = readSite()
        // Without its own address the site isn't open yet, so search engines should leave it alone.
        const lines = url
          ? [
              'User-agent: *',
              `Disallow: ${publicPath('/dat-hang')}`,
              `Disallow: ${publicPath('/don-hang/')}`,
              `Sitemap: ${url}/sitemap.xml`,
            ]
          : ['User-agent: *', 'Disallow: /']
        return new Response(`${lines.join('\n')}\n`, { headers: { 'content-type': 'text/plain' } })
      },
    },
  },
})
