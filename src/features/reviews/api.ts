import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { http } from '../../lib/api/http'
import type { QueryParams } from '../../lib/api/types'
import { createResource } from '../../lib/crud/resource'
import { reviewCountsSchema, reviewSchema } from './model'
import type { DeclineReason, Review } from './model'

type Answer = { reply?: string } & (
  | { status?: 'published' }
  | { status: 'declined'; reason: DeclineReason }
)

export const reviewsResource = createResource<Review, never, Answer & { writtenAt: string }>({
  key: 'reviews',
  path: '/reviews',
  schema: reviewSchema,
})

/** The search params of the page as the API takes them, which has no word for every status. */
export const reviewQuery = ({ status, ...rest }: QueryParams): QueryParams => ({
  ...rest,
  status: status === 'all' ? undefined : status,
})

/** Under the key of the reviews, so that every answer to one counts them again. */
export const reviewCountsQuery = queryOptions({
  queryKey: [...reviewsResource.keys.all, 'counts'],
  queryFn: ({ signal }) => http.get('/reviews/counts', reviewCountsSchema, { signal }),
})

/** The API refuses it when the customer has changed the review since. Then the new one shows. */
export const answerReview = ({ id, writtenAt }: Review) =>
  mutationOptions({
    mutationFn: (answer: Answer) => reviewsResource.api.update(id, { ...answer, writtenAt }),
    onSuccess: (review, _answer, _onMutateResult, { client }) =>
      reviewsResource.saved(client, review),
    onError: (_error, _answer, _onMutateResult, { client }) => reviewsResource.invalidate(client),
  })
