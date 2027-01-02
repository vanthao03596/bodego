import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ListResults } from '../../../components/list'
import { EmptyState, ListSkeleton } from '../../../components/ui'
import { reviewQuery, reviewsResource } from '../../../features/reviews/api'
import { loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'
import { columns } from './-components/columns'

export const Route = createFileRoute('/_app/reviews/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: reviewsResource.queries.list(reviewQuery(deps)) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: ReviewsResults,
})

function ReviewsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { q, status, rating, photos, sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="reviews"
      data={data}
      caption={m.reviews()}
      noun={m.noun_review}
      columns={columns}
      sort={{ sort, dir }}
      view={{ status }}
      empty={
        q === '' &&
        !rating &&
        !photos && (
          <EmptyState
            title={status === 'waiting' ? m.reviews_none_waiting() : m.reviews_none_yet()}
            description={m.reviews_where_they_come_from()}
          />
        )
      }
    />
  )
}
