import { Link } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'

import { percentOff } from '../lib/format'
import type { Card, Color, Swatch } from '../lib/shop'
import { useMoney } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { CardCompare } from './compare'
import { ChangingPhoto, Photo } from './photo'
import { QuickAddButton, QuickAddStrip, stripTitle, useQuickAdd } from './quick-add'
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
  const asked = product.colors.find(({ name, imageId }) => imageId && colors.includes(name))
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
        <div ref={box} className="relative aspect-4/5 overflow-hidden rounded-md bg-tile">
          <ChangingPhoto
            id={photo}
            alt={
              color && photo !== product.imageId
                ? `${product.title}, ${color.label}`
                : product.imageAlt || product.title
            }
            first={first}
          />
          {next && over !== undefined && (
            <div
              className={`absolute inset-0 transition-opacity duration-200 ease-[ease] motion-reduce:transition-none ${over && !active ? 'delay-75' : 'opacity-0'}`}
            >
              <Photo key={next} id={next} alt="" fade />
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
              {m.card_no_photo({ color: color.label })}
            </span>
          )}
        </div>
        <div className="mt-3 flex flex-col gap-1">
          <h3 className="text-[0.9375rem] leading-snug">
            {/* All of the card leads to the product, except for its buttons. */}
            <Link
              to="/san-pham/$handle"
              params={{ handle: product.handle }}
              search={{ mau: color === obvious ? undefined : color?.name }}
              className="after:absolute after:inset-0 after:rounded-md hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--ui-ring)"
            >
              {product.title}
            </Link>
          </h3>
          <p className="flex flex-wrap items-baseline gap-x-2 text-[0.9375rem]">
            <span className={`font-medium ${before ? 'text-reduced' : ''}`}>
              {product.ranges && <span className="font-normal">{m.from()} </span>}
              {formatMoney(price)}
            </span>
            {before && (
              <s className="text-sm text-muted-foreground">
                <span className="sr-only">{m.price_before()} </span>
                {formatMoney(before)}
              </s>
            )}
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

interface ColorsProps {
  product: Card
  /** The one in the photo. */
  shown?: Color
  onPick: (color: Color) => void
}

/** The colors a product comes in. On a phone, the ones that don't fit are a swipe away. */
function Colors({ product, shown, onPick }: ColorsProps) {
  return (
    <div
      role="group"
      aria-label={m.card_colors({ title: product.title })}
      className="relative z-10 -ml-[0.5625rem] flex [scrollbar-width:none] overflow-x-auto mask-r-from-[calc(100%-0.5625rem)] pointer-fine:flex-wrap"
    >
      {product.colors.map((color) => (
        <button
          key={color.name}
          type="button"
          aria-pressed={color === shown}
          aria-label={color.soldOut ? `${color.label}, ${m.product_sold_out()}` : color.label}
          title={color.label}
          onClick={() => onPick(color)}
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-sm focus-visible:-outline-offset-2"
        >
          <span
            className={`relative flex size-[1.375rem] items-center justify-center rounded-full outline-2 outline-offset-2 transition-[outline-color] ${color === shown ? 'outline-(--ui-ring)' : 'outline-transparent'}`}
          >
            <Dot color={color} className="size-full" />
            {color.hex === null && (
              <span aria-hidden="true" className="absolute text-[0.6875rem]">
                {color.label.slice(0, 2)}
              </span>
            )}
            {color.soldOut && <Strike className="inset-0 rounded-full" />}
          </span>
        </button>
      ))}
    </div>
  )
}

export function Dot({ color, className = '' }: { color: Swatch; className?: string }) {
  const one = color.hex ?? 'transparent'
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 rounded-full border border-foreground/35 ${className}`}
      style={{
        background: color.hex2 ? `linear-gradient(135deg, ${one} 50%, ${color.hex2} 50%)` : one,
      }}
    />
  )
}

const grid = 'grid grid-cols-2 gap-x-3 gap-y-7 md:gap-x-4 md:gap-y-9'
export const cardGrid = `${grid} md:grid-cols-4`
/** Beside a column of filters. */
export const narrowCardGrid = `${grid} lg:grid-cols-3`
