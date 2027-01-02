import { Stars, useScore } from '../../../components/stars'
import { gently } from '../../../lib/motion'
import { m } from '../../../paraglide/messages'
import { reviewsId } from './customer-reviews'

/** What customers give the product, below its name. Leads to what they say. */
export function Score({ rating = 0, reviewCount = 0 }: { rating?: number; reviewCount?: number }) {
  const score = useScore()
  return (
    <a
      href={`#${reviewsId}`}
      onClick={(event) => {
        const reviews = document.getElementById(reviewsId)
        if (!reviews) return
        // Without the address, which would be one more step on the way back.
        event.preventDefault()
        reviews.scrollIntoView({ behavior: gently() })
        reviews.focus({ preventScroll: true })
      }}
      className="group/score mt-1 inline-flex min-h-8 items-center gap-2.5 text-[0.9375rem]"
    >
      <Stars rating={rating} />
      <span className="underline decoration-input underline-offset-3 group-hover/score:decoration-current">
        {m.reviews_score({ rating: score(rating), count: reviewCount })}
      </span>
    </a>
  )
}
