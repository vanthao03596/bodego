import { useEffect, useRef } from 'react'

import type { Block, Item } from '../lib/shop'
import { m } from '../paraglide/messages'
import { Bar } from './bar'
import { Photo } from './photo'

interface ReviewsProps {
  block: Block
  /** The one to bring into view, counted from 1. */
  shown?: number
}

/** Two or four are even in two columns, and one alone is in the middle. */
const columns = (count: number) =>
  count === 1
    ? 'md:max-w-2xl md:mx-auto md:grid-cols-1'
    : `md:mx-0 ${count === 2 || count === 4 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'}`

/** What customers say, as staff typed it in. */
export function Reviews({ block: { title, items }, shown }: ReviewsProps) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!shown) return
    const review = list.current?.children[shown - 1]
    if (!(list.current && review instanceof HTMLElement)) return
    const room = list.current.clientWidth - review.offsetWidth
    list.current.scrollTo({ left: review.offsetLeft - room / 2 })
  }, [shown])
  return (
    <section className="shell">
      {title && (
        <h2 className="heading mb-3 text-[1.75rem] text-balance md:mb-5 md:text-[2.125rem]">
          {title}
        </h2>
      )}
      {/* On a phone the next one looks around the corner. */}
      <ul
        ref={list}
        className={`strip snap-x gap-3 md:grid md:gap-4 md:overflow-visible md:px-0 ${columns(items?.length ?? 3)}`}
      >
        {(items ?? [undefined, undefined, undefined]).map((item, index) => (
          <li
            key={index}
            className={`flex shrink-0 snap-start flex-col gap-3 rounded-lg bg-tile p-5 md:w-auto md:p-6 ${items?.length === 1 ? 'w-full' : 'w-[min(19rem,82%)]'}`}
          >
            {item ? (
              <Review {...item} />
            ) : (
              <p>
                <Bar className="w-full" /> <Bar className="w-full" /> <Bar className="w-2/3" />
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Review({ title, body, detail, rating, imageId }: Item) {
  return (
    <>
      {rating > 0 && <Stars rating={rating} />}
      <blockquote className="flex-1 wrap-anywhere whitespace-pre-line md:text-[1.0625rem]">
        {body}
      </blockquote>
      <div className="flex items-center gap-3">
        {imageId && (
          <span className="size-12 shrink-0 overflow-hidden rounded-md bg-background">
            <Photo id={imageId} alt="" size="thumb" />
          </span>
        )}
        <div className="min-w-0 wrap-anywhere">
          <p className="font-medium">{title}</p>
          {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
        </div>
      </div>
    </>
  )
}

function Stars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={m.reviews_stars({ rating })} className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          viewBox="0 0 20 20"
          className={`size-[1.125rem] text-primary ${star > rating ? 'opacity-25' : ''}`}
        >
          <path
            fill="currentColor"
            d="m10 1.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"
          />
        </svg>
      ))}
    </span>
  )
}
