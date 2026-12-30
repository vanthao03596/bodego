import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import { Card, Skeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { foldersQuery, imagesQuery } from '../../features/media/api'
import { Library } from '../../features/media/library'
import { firstView, libraryViewSchema } from '../../features/media/model'
import { deferQuery, loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/media')({
  validateSearch: libraryViewSchema.extend({
    /** The image that is shown large. */
    image: z.uuid().optional().catch(undefined),
  }),
  search: { middlewares: [stripSearchParams(firstView)] },
  loader: async ({ context: { queryClient }, location }) => {
    // The page waits for this one too, but keeps the last images on screen meanwhile.
    deferQuery(queryClient, imagesQuery(libraryViewSchema.parse(location.search), 1))
    await loadQuery(queryClient, foldersQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.media_library()) }] }),
  pendingComponent: () => <Skeleton className="h-96" />,
  component: MediaPage,
})

function MediaPage() {
  const { image, ...search } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [selected, setSelected] = useState<ReadonlyArray<string>>(image ? [image] : [])
  return (
    <div className="flex h-[calc(100dvh-2*var(--page-gap))] flex-col gap-4 max-md:h-[calc(100dvh-3.5rem-env(safe-area-inset-top)-2*var(--page-gap))]">
      <h1 className="text-2xl font-semibold tracking-tight">{m.media_library()}</h1>
      <Card className="min-h-0 flex-1 overflow-hidden max-md:-mx-4 max-md:-mb-page max-md:rounded-none max-md:border-x-0 max-md:border-b-0">
        <Library
          view={search}
          onViewChange={(view) => navigate({ search: view })}
          selected={selected}
          onSelectedChange={setSelected}
          open={image}
          onOpenChange={(id, step) =>
            navigate({ search: (now) => ({ ...now, image: id }), replace: step ?? false })
          }
        />
      </Card>
    </div>
  )
}
