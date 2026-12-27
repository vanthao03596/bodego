import { createFileRoute } from '@tanstack/react-router'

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
              'Disallow: /dat-hang',
              'Disallow: /don-hang/',
              `Sitemap: ${url}/sitemap.xml`,
            ]
          : ['User-agent: *', 'Disallow: /']
        return new Response(`${lines.join('\n')}\n`, { headers: { 'content-type': 'text/plain' } })
      },
    },
  },
})
