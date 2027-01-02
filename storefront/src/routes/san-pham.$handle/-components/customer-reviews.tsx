import { Radio, RadioGroup } from '@ui-sdk/react/radio'
import { useRef, useState } from 'react'

import { Button, ButtonLink } from '../../../components/button'
import { ReviewPhotos } from '../../../components/photo-viewer'
import { Stars, useScore } from '../../../components/stars'
import type { Product, Review, ReviewFilter } from '../../../lib/shop'
import { useDates } from '../../../lib/use-shop'
import { m } from '../../../paraglide/messages'
import { getReviews } from '../../../shop/products.functions'

/** Where the stars below the product's name lead. */
export const reviewsId = 'danh-gia'

/** So many have to say how it fits before it says something about the product. */
const ENOUGH_FITS = 3

/** What people who bought the product say about it. */
export function CustomerReviews({ product }: { product: Product }) {
  const { reviews, handle } = product
  const score = useScore()
  if (reviews.count === 0) return null
  const { count, average, stars, tight, right, loose } = reviews
  const fits = tight + right + loose
  const share = (part: number) => `${Math.round((part / fits) * 100)}%`
  return (
    <section id={reviewsId} aria-labelledby={`${reviewsId}-title`} className="shell mt-10 md:mt-16">
      <h2
        id={`${reviewsId}-title`}
        className="heading mb-4 text-[1.625rem] md:mb-5 md:text-[2.125rem]"
      >
        {m.reviews_title()}
      </h2>
      <div className="grid gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:items-start">
        <div className="flex flex-col items-start gap-5 md:sticky md:top-24">
          <div className="flex items-center gap-4">
            <p aria-hidden="true" className="heading text-[3.25rem] leading-none">
              {score(average)}
            </p>
            <div>
              <Stars rating={average} />
              <p className="mt-1 text-sm text-muted-foreground">{m.reviews_from({ count })}</p>
            </div>
          </div>
          <Bars
            rows={[5, 4, 3, 2, 1].map((rating) => ({
              name: m.reviews_rating({ rating }),
              part: stars[rating - 1] / count,
              value: String(stars[rating - 1]),
            }))}
          />
          {fits >= ENOUGH_FITS && (
            <div className="w-full max-w-md">
              <h3 className="mb-1.5 font-medium">{m.review_fit()}</h3>
              <Bars
                rows={[
                  { name: m.review_fit_tight(), part: tight / fits, value: share(tight) },
                  { name: m.review_fit_right(), part: right / fits, value: share(right) },
                  { name: m.review_fit_loose(), part: loose / fits, value: share(loose) },
                ]}
              />
            </div>
          )}
          <div className="flex flex-col items-start gap-2">
            <ButtonLink look="outline" to="/tra-cuu-don">
              {m.reviews_write()}
            </ButtonLink>
            <p className="text-sm text-muted-foreground">{m.reviews_write_hint()}</p>
          </div>
        </div>
        <ReviewList handle={handle} reviews={reviews} />
      </div>
    </section>
  )
}

/** How many say what. The bar is as long as their part of all. */
const Bars = ({ rows }: { rows: Array<{ name: string; part: number; value: string }> }) => (
  <dl className="grid w-full max-w-md grid-cols-[minmax(3rem,auto)_minmax(0,1fr)_minmax(2.25rem,auto)] items-center gap-x-4 gap-y-1.5 text-sm">
    {rows.map(({ name, part, value }) => (
      <div key={name} className="col-span-3 grid grid-cols-subgrid items-center">
        <dt>{name}</dt>
        <dd aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-tile">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${part * 100}%` }}
          />
        </dd>
        <dd className="text-right text-muted-foreground tabular-nums">{value}</dd>
      </div>
    ))}
  </dl>
)

const filters: Array<{ name: ReviewFilter; label: (input: { count: number }) => string }> = [
  { name: 'all', label: () => m.reviews_all() },
  { name: 'photos', label: m.reviews_with_photos },
  { name: '5', label: () => m.reviews_rating({ rating: 5 }) },
  { name: '4', label: () => m.reviews_rating({ rating: 4 }) },
  { name: 'low', label: () => m.reviews_low() },
]

function ReviewList({ handle, reviews }: { handle: string; reviews: Product['reviews'] }) {
  const { count, photos, stars } = reviews
  const [only, setOnly] = useState<ReviewFilter>('all')
  const [list, setList] = useState({ items: reviews.items, total: count, page: 1 })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const asked = useRef(0)
  const first = useRef<HTMLUListElement>(null)

  const counts: Record<ReviewFilter, number> = {
    all: count,
    photos,
    5: stars[4],
    4: stars[3],
    low: stars[0] + stars[1] + stars[2],
  }
  // One that leaves nothing, or everything, is of no use.
  const useful = filters.filter(
    ({ name }) => name === 'all' || (counts[name] > 0 && counts[name] < count),
  )

  const load = async (next: ReviewFilter, page: number) => {
    const turn = ++asked.current
    setBusy(true)
    setProblem(undefined)
    try {
      const found = await getReviews({ data: { handle, only: next, page } })
      if (turn !== asked.current) return
      setList((now) => {
        if (page === 1) return { ...found, page }
        // One that was published meanwhile moves the others down, to be there twice.
        const known = new Set(now.items.map(({ id }) => id))
        const items = [...now.items, ...found.items.filter(({ id }) => !known.has(id))]
        return { items, total: found.total, page }
      })
      if (page > 1) {
        const at = list.items.length
        requestAnimationFrame(() => {
          const one = first.current?.children[at]
          if (one instanceof HTMLElement) one.focus({ preventScroll: true })
        })
      }
    } catch {
      if (turn === asked.current) setProblem(m.offline())
    } finally {
      if (turn === asked.current) setBusy(false)
    }
  }

  return (
    <div className="min-w-0">
      {useful.length > 2 && (
        <RadioGroup
          aria-label={m.reviews_filter()}
          value={only}
          onValueChange={(next) => {
            setOnly(next as ReviewFilter)
            void load(next as ReviewFilter, 1)
          }}
          className="strip flex-row gap-2 pb-4 md:mx-0 md:flex-wrap md:px-0"
        >
          {useful.map(({ name, label }) => (
            <Radio
              key={name}
              value={name}
              className="h-11 w-auto shrink-0 pressable rounded-button border-0 bg-tile px-4.5 text-[0.9375rem] font-medium whitespace-nowrap text-foreground hover:bg-border data-checked:bg-primary data-checked:text-primary-foreground"
            >
              {label({ count: counts[name] })}
            </Radio>
          ))}
        </RadioGroup>
      )}
      <ul
        ref={first}
        aria-busy={busy}
        className={`transition-opacity duration-150 ${busy ? 'opacity-60' : ''}`}
      >
        {list.items.map((review) => (
          <li
            key={review.id}
            tabIndex={-1}
            className="flex flex-col gap-2 border-t border-border py-5 outline-none"
          >
            <Said review={review} />
          </li>
        ))}
      </ul>
      {list.items.length < list.total && (
        <Button look="outline" onClick={() => load(only, list.page + 1)}>
          {m.reviews_more({ count: list.total - list.items.length })}
        </Button>
      )}
      <p role="alert" className="mt-2 text-sm font-medium text-sale empty:hidden">
        {problem}
      </p>
    </div>
  )
}

const fitWords = {
  tight: m.reviews_fits_tight,
  right: m.reviews_fits_right,
  loose: m.reviews_fits_loose,
}

/** So that one customer doesn't push all others off the screen. */
function LongText({ text }: { text: string }) {
  const [whole, setWhole] = useState(false)
  // More than six lines, also on a wide screen.
  const long = !whole && (text.length > 600 || text.split('\n').length > 6)
  const said = useRef<HTMLParagraphElement>(null)
  return (
    <div>
      <p
        ref={said}
        tabIndex={-1}
        className={`whitespace-pre-line outline-none ${long ? 'line-clamp-6' : ''}`}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          className="relative mt-1 font-medium underline decoration-input underline-offset-3 after:absolute after:-inset-3 hover:decoration-current"
          onClick={() => {
            setWhole(true)
            said.current?.focus({ preventScroll: true })
          }}
        >
          {m.reviews_whole()}
        </button>
      )}
    </div>
  )
}

function Said({ review }: { review: Review }) {
  const { formatPast } = useDates()
  const { rating, body, photos, variants, fit, reply, at } = review
  const author = review.author || m.reviews_nameless()
  const bought = variants.length > 0 && m.reviews_bought({ what: variants.join(', ') })
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <Stars rating={rating} />
        <time dateTime={at} className="text-sm text-muted-foreground">
          {formatPast(at)}
        </time>
      </div>
      {body && <LongText text={body} />}
      <ReviewPhotos photos={photos} of={author} />
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{author}</span>{' '}
        {[bought, fit && fitWords[fit]()].filter(Boolean).join(', ')}
      </p>
      {reply && (
        <div className="mt-1 rounded-md bg-tile px-4 py-3 text-[0.9375rem]">
          <p className="font-medium">{m.reviews_reply()}</p>
          <LongText text={reply} />
        </div>
      )}
    </>
  )
}
