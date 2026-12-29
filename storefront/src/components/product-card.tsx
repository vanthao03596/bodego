import { Link } from '@tanstack/react-router'

import { percentOff } from '../lib/format'
import type { Card, Swatch } from '../lib/shop'
import { useMoney } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { CardCompare } from './compare'
import { Photo } from './photo'

export function ProductCard({ product, first }: { product: Card; first?: boolean }) {
  const { formatMoney } = useMoney()
  const { price, compareAtPrice: before } = product
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Link
        to="/san-pham/$handle"
        params={{ handle: product.handle }}
        className="group flex min-w-0 flex-col gap-2 rounded-md"
      >
        <div className="relative aspect-[5/6] overflow-hidden rounded-md bg-tile">
          <Photo id={product.imageId} alt={product.imageAlt || product.title} first={first} />
          {(product.soldOut || (before && percentOff(price, before) > 0)) && (
            <span
              className={`absolute top-2 left-2 rounded-sm bg-white px-2 py-0.5 text-sm font-semibold ${product.soldOut ? '' : 'text-sale'}`}
            >
              {product.soldOut ? m.sold_out() : `-${percentOff(price, before ?? price)}%`}
            </span>
          )}
        </div>
        <Dots colors={product.colors} />
        <div>
          <h3 className="text-[0.9375rem] leading-snug group-hover:underline">{product.title}</h3>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">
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
      </Link>
      <CardCompare product={product} />
    </div>
  )
}

/** The colors a product comes in. The space stays when there are none, so that names line up. */
function Dots({ colors }: { colors: Array<Swatch> }) {
  const shown = colors.slice(0, 5)
  return (
    <div className="flex h-4 items-center gap-1.5">
      {shown.length > 0 && (
        <span className="sr-only">
          {m.card_colors({ names: colors.map((color) => color.label).join(', ') })}
        </span>
      )}
      {shown.map((color) => (
        <Dot key={color.name} color={color} className="size-3.5" />
      ))}
      {colors.length > shown.length && (
        <span aria-hidden="true" className="text-sm text-muted-foreground">
          +{colors.length - shown.length}
        </span>
      )}
    </div>
  )
}

export function Dot({ color, className = '' }: { color: Swatch; className?: string }) {
  const one = color.hex ?? 'transparent'
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 rounded-full border border-black/25 ${className}`}
      style={{
        background: color.hex2 ? `linear-gradient(135deg, ${one} 50%, ${color.hex2} 50%)` : one,
      }}
    />
  )
}

export const cardGrid =
  'grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 md:gap-x-5 md:gap-y-9 lg:grid-cols-4'
