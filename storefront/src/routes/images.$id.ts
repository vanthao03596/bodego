import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { apiUrl } from '../server/env.server'

/** Product photos come from the API, which customers can't reach themselves. */
export const Route = createFileRoute('/images/$id')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        if (!z.uuid().safeParse(params.id).success) return new Response(null, { status: 404 })
        const { searchParams: asked } = new URL(request.url)
        const width = /^\d{1,4}$/.exec(asked.get('width') ?? '')
        // Emails ask for the small square.
        const size =
          asked.get('size') === 'thumb' ? '?size=thumb' : width ? `?width=${width[0]}` : ''
        const image = await fetch(`${apiUrl()}/images/${params.id}${size}`, {
          signal: request.signal,
          redirect: 'manual',
        })
        // Another photo took its place, and may be replaced as well: this address isn't its own.
        const to = image.headers.get('location')
        if (!image.ok && !to) {
          return new Response(null, { status: image.status === 404 ? 404 : 502 })
        }
        const headers = new Headers()
        for (const name of [
          'content-type',
          'content-length',
          'cache-control',
          'content-security-policy',
          'location',
        ]) {
          const value = image.headers.get(name)
          if (value) headers.set(name, value)
        }
        return new Response(image.body, { status: image.status, headers })
      },
    },
  },
})
