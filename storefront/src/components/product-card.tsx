import { Link } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'

import { optionValue, percentOff } from '../lib/format'
import { sameWord } from '../lib/listing-search'
import type { Card, Color, Swatch } from '../lib/shop'
import { useMoney } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { Bar } from './bar'
import { CardCompare } from './compare'
import { ChangingPhoto, Photo } from './photo'
import { QuickAddButton, QuickAddStrip, stripTitle, useQuickAdd } from './quick-add'
import { Star, useScore } from './stars'
import { Strike } from './strike'

interface ProductCardProps {
  product: Card
  first?: boolean
  /** The colors that the list is narrowed down to: the card opens on one of them. */
  colors?: Array<string>
}

/**
 * A product in a list. A color changes the photo and asks for the size at the foot of it, and a size
 * goes into the cart at once. Under a mouse the photo makes way for the next one of the same color.
 */
export function ProductCard({ product, first, colors = [] }: ProductCardProps) {
  const { formatMoney } = useMoney()
  const { price, compareAtPrice: before } = product
  const asked = product.colors.find(
    ({ name, imageId }) => imageId && colors.some((color) => sameWord(color, name)),
  )
  const [color, setColor] = useState(
    asked ?? product.colors.find(({ imageId }) => imageId && imageId === product.imageId),
  )
  const [photo, setPhoto] = useState(asked?.imageId ?? product.imageId)
  const { strip, busy, start, pick, close } = useQuickAdd(product, setPhoto)
  const self = useRef<HTMLDivElement>(null)
  const plus = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)

  const show = (next: Color) => {
    setColor(next)
    if (next.imageId) setPhoto(next.imageId)
  }
  const dismiss = () => {
    refocus.current = true
    close()
  }
  // Before the cart opens, which gives the focus back to what had it.
  useLayoutEffect(() => {
    // The strip took the focus with it. The plus is back in its place.
    if (strip || !refocus.current) return
    refocus.current = false
    if (document.activeElement === document.body) plus.current?.focus({ preventScroll: true })
  }, [strip])

  // One card at a time: a tap anywhere else closes this one, and scrolling doesn't.
  const active = busy || strip !== undefined
  const onEvent = useEffectEvent((event: Event) => {
    if (event instanceof KeyboardEvent) {
      if (event.key === 'Escape') dismiss()
    } else if (self.current && !event.composedPath().includes(self.current)) close()
  })
  useEffect(() => {
    if (!active) return undefined
    const listen = (event: Event) => onEvent(event)
    document.addEventListener('click', listen)
    document.addEventListener('keydown', listen)
    return () => {
      document.removeEventListener('click', listen)
      document.removeEventListener('keydown', listen)
    }
  }, [active])

  // Undefined until the mouse first gets there, which is soon enough to load the other photo.
  const [over, setOver] = useState<boolean>()
  const box = useRef<HTMLDivElement>(null)
  // The link lies over all of the card, so the photo itself never hears of the mouse.
  const onMouse = ({ pointerType, clientY }: PointerEvent) => {
    const bottom = box.current?.getBoundingClientRect().bottom ?? 0
    const now = pointerType === 'mouse' && clientY < bottom
    if (now !== (over ?? false)) setOver(now)
  }
  // The photo of a size or of another color isn't the one that comes before it.
  const own = color ?? product
  const next = photo === own.imageId ? own.nextImageId : null

  // The page chooses this one by itself, and then its address stays short.
  const obvious = product.colors.find(({ soldOut }) => !soldOut) ?? product.colors.at(0)
  const off = before ? percentOff(price, before) : 0
  const badge = product.soldOut ? m.sold_out() : off > 0 && `-${off}%`
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        ref={self}
        onPointerEnter={onMouse}
        onPointerMove={onMouse}
        onPointerLeave={() => over && setOver(false)}
        className="group/card relative isolate grid grid-cols-1"
      >
        <div
          ref={box}
          className={`${look.photo} relative overflow-hidden transition-[scale] duration-150 ease-out motion-safe:group-has-[h3_a:active]/card:scale-[0.985]`}
        >
          <ChangingPhoto
            id={photo}
            alt={
              color && photo !== product.imageId
                ? `${product.title}, ${color.label}`
                : product.imageAlt || product.title
            }
            size="card"
            first={first}
          />
          {next && over !== undefined && (
            <div
              className={`absolute inset-0 transition-opacity duration-200 ease-[ease] motion-reduce:transition-none ${over && !active ? 'delay-75' : 'opacity-0'}`}
            >
              <Photo key={next} id={next} alt="" size="card" fade />
            </div>
          )}
          {badge && (
            <span
              className={`absolute top-2 left-2 rounded-button bg-background px-2.5 py-0.5 text-sm font-medium md:top-2.5 md:left-2.5 ${product.soldOut ? 'text-ink' : 'text-sale'}`}
            >
              {badge}
            </span>
          )}
          {color && !color.imageId && (
            <span
              className={`absolute inset-x-2 rounded-sm bg-ink px-2 py-1 text-center text-[0.8125rem] leading-snug text-white ${badge ? 'top-11' : 'top-2'}`}
            >
              {m.card_no_photo({
                what: optionValue(product.colorOption?.label ?? '', color.label),
              })}
            </span>
          )}
        </div>
        <div className={look.texts}>
          <h3 className={`${look.title} line-clamp-3`}>
            {/* All of the card leads to the product, except for its buttons. */}
            <Link
              to="/san-pham/$handle"
              params={{ handle: product.handle }}
              search={{ mau: color === obvious ? undefined : color?.name }}
              state={{ product }}
              className="after:absolute after:inset-0 after:rounded-md hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--ui-ring)"
            >
              {product.title}
            </Link>
          </h3>
          <p className={`${look.price} flex flex-wrap items-baseline gap-x-2`}>
            <span className={`font-medium whitespace-nowrap ${before ? 'text-reduced' : ''}`}>
              {product.ranges && <span className="font-normal">{m.from()} </span>}
              {formatMoney(price)}
            </span>
            {before && (
              <s className="text-sm whitespace-nowrap text-muted-foreground">
                <span className="sr-only">{m.price_before()} </span>
                {formatMoney(before)}
              </s>
            )}
            {product.reviewCount > 0 && <Score {...product} />}
          </p>
        </div>
        {!product.soldOut && !strip && (
          <QuickAddButton
            ref={plus}
            title={product.title}
            busy={busy}
            onClick={() => {
              const next = color ?? obvious
              if (next) show(next)
              return start(next?.name, 'plus')
            }}
          />
        )}
        {product.colors.length > 0 && (
          <Colors
            product={product}
            shown={color}
            onPick={(next) => {
              show(next)
              if (!product.soldOut) void start(next.name, 'color')
            }}
          />
        )}
        {/* After the colors, so that Tab goes from a color to its sizes. */}
        {strip && <QuickAddStrip strip={strip} onPick={pick} onClose={dismiss} />}
        <p role="status" className="sr-only">
          {strip && stripTitle(strip)}
        </p>
      </div>
      <CardCompare product={product} />
    </div>
  )
}

/** What customers give it. It's beside the price, or below where there's no room. */
function Score({ rating, reviewCount }: Pick<Card, 'rating' | 'reviewCount'>) {
  const score = useScore()
  return (
    <span className="text-sm whitespace-nowrap text-muted-foreground">
      <span className="sr-only">
        {m.reviews_stars({ rating: score(rating) })}, {m.reviews({ count: reviewCount })}
      </span>
      <span aria-hidden="true">
        <Star className="mr-1 inline size-3.5 align-[-0.125em] text-primary" />
        {score(rating)} ({reviewCount})
      </span>
    </span>
  )
}

/** Shared with the place that is kept for a card. */
const look = {
  photo: 'aspect-4/5 rounded-md bg-tile',
  texts: 'mt-3 flex flex-col gap-1',
  title: 'text-[0.9375rem] leading-snug',
  price: 'text-[0.9375rem]',
}

/** Keeps the place of a card whose product is on its way. Most have a line of colors. */
export function CardSkeleton() {
  return (
    <div inert className="flex min-w-0 flex-col gap-2">
      <div className="grid grid-cols-1">
        <div className={look.photo} />
        <div className={look.texts}>
          <p className={look.title}>
            <Bar className="w-4/5" />
          </p>
          <p className={look.price}>
            <Bar className="w-2/5" />
          </p>
        </div>
        <div className="flex h-11 items-center gap-[1.125rem]">
          {Array.from({ length: 3 }, (_, index) => (
            <Bar key={index} className="size-[1.375rem] rounded-full" />
          ))}
        </div>
      </div>
      <CardCompare product={{ handle: '', title: '', imageId: null }} />
    </div>
  )
}

interface ColorsProps {
  product: Card
  /** The one in the photo. */
  shown?: Color
  onPick: (color: Color) => void
}

/** On a phone half of the fourth one shows, so that people know there are more. */
const photoButton = 'min-w-11 p-1 pointer-coarse:min-w-[min(28%,3.25rem)]'

/** The colors a product comes in. On a phone, the ones that don't fit are a swipe away. */
function Colors({ product, shown, onPick }: ColorsProps) {
  const inPhotos = product.colorOption?.display === 'image'
  return (
    <div
      role="group"
      aria-label={m.card_colors({
        option: product.colorOption?.label ?? '',
        title: product.title,
      })}
      className={`relative z-10 flex [scrollbar-width:none] overflow-x-auto overscroll-x-contain pointer-fine:flex-wrap ${inPhotos ? 'mt-1.5 -ml-1 mask-r-from-[calc(100%-0.25rem)]' : '-ml-[0.5625rem] mask-r-from-[calc(100%-0.5625rem)]'}`}
    >
      {product.colors.map((color) => (
        <button
          key={color.name}
          type="button"
          aria-pressed={color === shown}
          aria-label={color.soldOut ? `${color.label}, ${m.product_sold_out()}` : color.label}
          title={color.label}
          onClick={() => onPick(color)}
          className={`flex max-w-full shrink-0 pressable justify-center rounded-sm [--pressed:0.9] focus-visible:-outline-offset-2 ${inPhotos ? photoButton : 'h-11 items-center px-[0.5625rem]'}`}
        >
          <Look color={color} inPhotos={inPhotos} chosen={color === shown} />
        </button>
      ))}
    </div>
  )
}

/** What tells a color from the others: its photo, a dot, or its name if the shop has given neither. */
function Look({ color, inPhotos, chosen }: { color: Color; inPhotos: boolean; chosen: boolean }) {
  const ring = `relative outline-2 outline-offset-2 transition-[outline-color] ${chosen ? 'outline-(--ui-ring)' : 'outline-transparent'}`
  if (inPhotos && color.imageId) {
    return (
      <span className={`${ring} aspect-square w-full overflow-hidden rounded-sm bg-tile`}>
        <span className="absolute inset-0">
          <Photo id={color.imageId} alt="" size="thumb" />
        </span>
        {color.soldOut && <Strike edged className="inset-0" />}
      </span>
    )
  }
  if (!inPhotos && color.hex) {
    return (
      <span className={`${ring} flex size-[1.375rem] rounded-full`}>
        <Dot color={color} className="size-full" />
        {color.soldOut && <Strike edged className="inset-0 rounded-full" />}
      </span>
    )
  }
  return (
    <span
      className={`${ring} flex min-w-0 items-center overflow-hidden text-xs ${inPhotos ? 'justify-center rounded-sm bg-tile px-2 text-ink' : 'h-[1.375rem] rounded-full border border-foreground/35 px-2'}`}
    >
      <span className="truncate">{color.label}</span>
      {color.soldOut && <Strike className="inset-0" />}
    </span>
  )
}

export function Dot({ color, className = '' }: { color: Swatch; className?: string }) {
  const { hex, hex2 } = color
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 rounded-full border border-foreground/35 ${hex ? '' : 'border-dashed'} ${className}`}
      style={{
        // Under the border too, where a gradient would start over.
        background: hex2
          ? `linear-gradient(135deg, ${hex} 50%, ${hex2} 50%) border-box`
          : (hex ?? undefined),
      }}
    />
  )
}

const grid = 'grid grid-cols-2 gap-x-3 gap-y-7 md:gap-x-4 md:gap-y-9'
export const cardGrid = `${grid} md:grid-cols-4`
/** Beside a column of filters. */
export const narrowCardGrid = `${grid} lg:grid-cols-3`
