import { AreaLink } from '../../../../components/links'
import type { ListColumn } from '../../../../components/list'
import { Thumbnail } from '../../../../features/products/thumbnail'
import {
  authorOf,
  declineReasonLabels,
  fitLabels,
  reviewStatusLabels,
} from '../../../../features/reviews/model'
import type { Review } from '../../../../features/reviews/model'
import { formatList } from '../../../../lib/format'
import { m } from '../../../../lib/text'
import { ReviewContent } from './review-content'
import { ReviewActions } from './review-actions'

const fitOf = ({ fit }: Review) => (fit ? fitLabels[fit] : '')

export const columns: Array<ListColumn<Review, 'writtenAt'>> = [
  {
    id: 'review',
    header: m.review(),
    className: 'min-w-64 align-top',
    value: {
      [m.reviews_written_at()]: ({ writtenAt }) => new Date(writtenAt),
      [m.website_review_rating()]: ({ rating }) => rating,
      [m.activity_text()]: ({ body }) => body,
      [m.reviews_reply()]: ({ reply }) => reply,
    },
    cell: (review) => <ReviewContent review={review} />,
  },
  {
    id: 'product',
    header: m.product(),
    phone: 'plain',
    className: 'min-w-44 align-top',
    value: {
      [m.product()]: ({ title }) => title,
      [m.variant()]: ({ variants }) => formatList(variants),
      [m.reviews_fit()]: fitOf,
    },
    cell: (review) => (
      <span className="flex gap-3">
        <Thumbnail imageId={review.imageId} />
        <span className="min-w-0 wrap-anywhere">
          <AreaLink
            needs="products.view"
            to="/products/$productId"
            params={{ productId: review.productId }}
            className="font-medium text-foreground hover:underline"
          >
            {review.title}
          </AreaLink>
          {[formatList(review.variants), fitOf(review)].filter(Boolean).map((line) => (
            <span key={line} className="block text-muted-foreground">
              {line}
            </span>
          ))}
        </span>
      </span>
    ),
  },
  {
    id: 'buyer',
    header: m.reviews_buyer(),
    phone: 'plain',
    className: 'max-w-40 min-w-24 align-top wrap-anywhere',
    value: {
      [m.reviews_buyer()]: ({ author }) => author,
      [m.order()]: ({ orderNumber }) => orderNumber,
    },
    cell: (review) => (
      <span className="flex flex-col items-start max-md:flex-row max-md:flex-wrap max-md:gap-x-2">
        <span className="max-w-full text-foreground">{authorOf(review)}</span>
        <AreaLink needs="orders.view" to="/orders/$orderId" params={{ orderId: review.orderId }}>
          {m.reviews_order({ number: review.orderNumber })}
        </AreaLink>
      </span>
    ),
  },
  {
    id: 'status',
    header: m.status(),
    phone: 'plain',
    className: 'align-top',
    value: {
      [m.status()]: ({ status }) => reviewStatusLabels[status],
      [m.reason()]: ({ reason }) => (reason ? declineReasonLabels[reason] : ''),
    },
    cell: (review) => <ReviewActions review={review} />,
  },
]
