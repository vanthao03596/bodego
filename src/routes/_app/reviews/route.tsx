import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { FilterChips, ListToolbar, SelectFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { reviewCountsQuery, reviewQuery, reviewsResource } from '../../../features/reviews/api'
import { reviewStatusLabels, reviewStatuses } from '../../../features/reviews/model'
import { createListSearch } from '../../../lib/crud/list-search'
import { counted } from '../../../lib/format'
import { m } from '../../../lib/text'
import { columns } from './-components/columns'

const stars = ['5', '4', '3', '2', '1'] as const
const starText = (count: number) => m.reviews_stars({ count: counted(count) })
const starLabels = {
  5: starText(5),
  4: starText(4),
  3: starText(3),
  2: starText(2),
  1: starText(1),
}

const search = createListSearch({
  sortKeys: ['writtenAt'],
  defaultSort: 'writtenAt',
  defaultDir: 'desc',
  filters: {
    status: z
      .enum([...reviewStatuses, 'all'])
      .default('waiting')
      .catch('waiting'),
    rating: z.enum(stars).optional().catch(undefined),
    photos: z.literal('true').optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reviews')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, status: 'waiting' })] },
  head: () => ({ meta: [{ title: pageTitle(m.reviews()) }] }),
  component: ReviewsLayout,
})

function ReviewsLayout() {
  const { status, rating, photos } = Route.useSearch()
  const { data: counts } = useQuery(reviewCountsQuery)
  return (
    <div className="space-y-page">
      <PageHeader title={m.reviews()} description={m.reviews_description()} />
      <ListToolbar
        list="reviews"
        columns={columns}
        file={{
          name: m.filename_reviews(),
          rows: (query) => reviewsResource.api.export(reviewQuery(query)),
        }}
        tabs={{
          label: m.reviews_by_status(),
          views: [
            ...reviewStatuses.map((one) => ({
              label: reviewStatusLabels[one],
              search: { status: one },
              count: one === 'waiting' ? counts?.waiting : undefined,
              selected: status === one,
            })),
            { label: m.all(), search: { status: 'all' }, selected: status === 'all' },
          ],
        }}
        view={{ status }}
        placeholder={m.reviews_text_product_order()}
        filters={[rating, photos]}
      >
        <SelectFilter
          label={m.website_review_rating()}
          param="rating"
          options={stars}
          labels={starLabels}
          value={rating}
          emptyLabel={m.reviews_any_stars()}
        />
        <FilterChips
          label={m.image()}
          param="photos"
          options={['true']}
          labels={{ true: m.reviews_with_photos() }}
          value={photos}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
