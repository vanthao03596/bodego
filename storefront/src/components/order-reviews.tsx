import { useRef, useState } from 'react'

import type { Order, OrderKey, OwnReview, Reviewable } from '../lib/shop'
import { m } from '../paraglide/messages'
import { Photo } from './photo'
import { ReviewForm } from './review-form'
import type { Draft } from './review-form'
import { Star, Stars } from './stars'

interface OrderReviewsProps {
  order: Order
  /** How the customer got to the order. */
  by: OrderKey
  /** Shows the order as it is after a review. */
  onSent: (order: Order) => void | Promise<void>
}

/** What the customer thinks of everything that arrived. */
export function OrderReviews({ order, by, onSent }: OrderReviewsProps) {
  const { reviewable, reviewAs } = order
  const heading = useRef<HTMLHeadingElement>(null)
  /** What was filled in and not sent yet, by product. */
  const [drafts, setDrafts] = useState<Record<number, Draft | undefined>>({})
  /** The product whose form is open, or was last: the form still shows it while it closes. */
  const [asked, setAsked] = useState<{ id: number; open: boolean }>()
  const [sent, setSent] = useState(false)
  if (reviewable.length === 0) return null

  const draftOf = (item: Reviewable, own: OwnReview | null = item.review): Draft =>
    drafts[item.productId] ?? {
      rating: own?.rating ?? 0,
      fit: own?.fit ?? '',
      body: own?.body ?? '',
      author: own ? own.author : reviewAs,
      photos: own?.photos.map(({ id }) => ({ key: id, id })) ?? [],
    }
  const edit = (item: Reviewable, change: (draft: Draft) => Partial<Draft>) =>
    setDrafts((now) => {
      const draft = now[item.productId] ?? draftOf(item)
      return { ...now, [item.productId]: { ...draft, ...change(draft) } }
    })
  const open = (item: Reviewable, rating?: number) => {
    if (rating) edit(item, () => ({ rating }))
    setSent(false)
    setAsked({ id: item.productId, open: true })
  }
  const item = reviewable.find(({ productId }) => productId === asked?.id)
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-medium outline-none">
          {m.review_title()}
        </h2>
        <p role="status" className="text-sm text-muted-foreground">
          {sent ? m.review_sent() : reviewable.some(({ review }) => !review) && m.review_hint()}
        </p>
      </div>
      <ul className="flex flex-col gap-5">
        {reviewable.map((one) => (
          <li key={one.productId} className="flex gap-3.5">
            <span className="block aspect-4/5 h-fit w-16 shrink-0 overflow-hidden rounded-sm bg-tile">
              <Photo id={one.imageId} alt="" size="thumb" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.9375rem] leading-snug font-medium">{one.title}</p>
              {one.variants.length > 0 && (
                <p className="text-sm text-muted-foreground">{one.variants.join(', ')}</p>
              )}
              {one.review ? (
                <Written review={one.review} title={one.title} onEdit={() => open(one)} />
              ) : (
                <div
                  role="group"
                  aria-label={m.review_rate({ title: one.title })}
                  className="-ml-2 flex text-input"
                >
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <button
                      key={rating}
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={m.reviews_stars({ rating })}
                      onClick={() => open(one, rating)}
                      className="flex size-11 pressable items-center justify-center rounded-full [--pressed:0.85]"
                    >
                      <Star
                        filled={rating <= (drafts[one.productId]?.rating ?? 0)}
                        className={`size-7 ${rating <= (drafts[one.productId]?.rating ?? 0) ? 'text-primary' : ''}`}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {item && (
        <ReviewForm
          item={item}
          by={by}
          draft={draftOf(item)}
          onChange={(change) => edit(item, change)}
          open={asked?.open ?? false}
          onOpenChange={(now) => setAsked({ id: item.productId, open: now })}
          // The star that opened the form is gone once the review is there.
          finalFocus={() => (sent ? heading.current : undefined)}
          onSent={async (now) => {
            setSent(true)
            await onSent(now)
            setAsked({ id: item.productId, open: false })
            setDrafts((old) => ({ ...old, [item.productId]: undefined }))
          }}
        />
      )}
    </section>
  )
}

const states: Record<OwnReview['status'], () => string> = {
  waiting: m.review_waiting,
  published: m.review_published,
  declined: m.review_declined,
}
const reasons: Record<Exclude<OwnReview['reason'], ''>, () => string> = {
  spam: m.review_declined_spam,
  rude: m.review_declined_rude,
  obscene: m.review_declined_obscene,
  private: m.review_declined_private,
  illegal: m.review_declined_illegal,
}

function Written({
  review: { rating, body, status, reason, reply },
  title,
  onEdit,
}: {
  review: OwnReview
  title: string
  onEdit: () => void
}) {
  return (
    <div className="mt-2 flex flex-col items-start gap-1 text-sm">
      <Stars rating={rating} />
      {body && <p className="line-clamp-3 text-base whitespace-pre-line">{body}</p>}
      <p className="text-muted-foreground">
        {reason ? reasons[reason]() : states[status]()}{' '}
        <button
          type="button"
          aria-label={m.review_edit_of({ title })}
          aria-haspopup="dialog"
          onClick={onEdit}
          // Easy to hit, without moving the lines around it.
          className="relative text-foreground underline decoration-input underline-offset-3 after:absolute after:-inset-3 hover:decoration-current"
        >
          {m.review_edit()}
        </button>
      </p>
      {reply && (
        <p>
          <span className="font-medium">{m.reviews_reply()}: </span>
          {reply}
        </p>
      )}
    </div>
  )
}
