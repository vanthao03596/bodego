import { useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'

const shape = 'm10 1.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z'

interface StarProps {
  /** Or only its outline, for one that can be tapped. */
  filled?: boolean
  className?: string
}

export const Star = ({ filled = true, className = '' }: StarProps) => (
  <svg aria-hidden="true" viewBox="0 0 20 20" className={className}>
    <path
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? 0 : 1.2}
      strokeLinejoin="round"
      d={shape}
    />
  </svg>
)

interface StarsProps {
  /** Of five. The last one of an average can be a part. */
  rating: number
  /** What they say is in a text beside them. */
  quiet?: boolean
  className?: string
}

export function Stars({ rating, quiet, className = 'size-[1.125rem]' }: StarsProps) {
  const score = useScore()
  return (
    <span
      {...(quiet
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': m.reviews_stars({ rating: score(rating) }) })}
      className="flex shrink-0 gap-0.5 text-primary"
    >
      {[0, 1, 2, 3, 4].map((before) => {
        const part = Math.min(1, Math.max(0, rating - before))
        return (
          <span key={before} className={`relative ${className}`}>
            <Star className={`absolute inset-0 ${part < 1 ? 'opacity-25' : ''}`} />
            {part > 0 && part < 1 && (
              <span
                className="absolute inset-0"
                style={{ clipPath: `inset(0 ${100 - part * 100}% 0 0)` }}
              >
                <Star />
              </span>
            )}
          </span>
        )
      })}
    </span>
  )
}

/** Writes an average the way the shop's country does: "4,6". Whole stars stay whole. */
export function useScore() {
  const { locale } = useShop().shop
  return (rating: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(rating)
}
