import { useState } from 'react'

import { Button } from '../../../../components/button'
import { StarIcon } from '../../../../components/icons'
import type { Review } from '../../../../features/reviews/model'
import { counted, formatDateTime, formatRelative } from '../../../../lib/format'
import { m } from '../../../../lib/text'
import { cn } from '../../../../lib/utils'
import { ReviewPhotos } from './review-photos'

const Stars = ({ rating }: Pick<Review, 'rating'>) => (
  <span
    role="img"
    aria-label={m.reviews_stars({ count: counted(rating) })}
    className="flex gap-0.5 text-rating"
  >
    {[1, 2, 3, 4, 5].map((star) => (
      <StarIcon key={star} className={cn('size-4', star > rating && 'opacity-25')} />
    ))}
  </span>
)

interface ReviewTextProps {
  review: Review
  /** All of a long text at once, for a box that scrolls. */
  whole?: boolean
}

/** What the customer said, without what the shop does with it. */
export const ReviewText = ({
  review: { rating, body, writtenAt },
  whole = false,
}: ReviewTextProps) => (
  <>
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Stars rating={rating} />
      <time
        dateTime={writtenAt}
        title={formatDateTime(writtenAt)}
        className="text-muted-foreground"
      >
        {formatRelative(writtenAt)}
      </time>
    </span>
    {body && <LongText text={body} whole={whole} />}
  </>
)

export const ReviewContent = ({ review }: { review: Review }) => (
  <div className="grid gap-2">
    <ReviewText review={review} />
    <ReviewPhotos review={review} />
    {review.reply && (
      <div className="border-l-2 border-border-strong pl-3 text-muted-foreground">
        <p className="font-medium">{m.reviews_reply()}</p>
        <LongText text={review.reply} />
      </div>
    )}
  </div>
)

/** More than fits in six lines, however wide the column is. */
const isLong = (text: string) => text.length > 480 || text.split('\n').length > 6

function LongText({ text, whole = false }: { text: string; whole?: boolean }) {
  const [open, setOpen] = useState(false)
  const long = !whole && isLong(text)
  return (
    <div>
      <p
        className={cn(
          'max-w-prose wrap-anywhere whitespace-pre-line',
          long && !open && 'line-clamp-6',
        )}
      >
        {text}
      </p>
      {long && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          className="flush-l text-link"
          onClick={() => setOpen(!open)}
        >
          {open ? m.reviews_show_less() : m.reviews_show_all()}
        </Button>
      )}
    </div>
  )
}
