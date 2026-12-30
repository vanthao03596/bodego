import { isNotFound } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import type { ComponentProps } from 'react'

import { lettersOf, withinSentence } from '../lib/format'
import type { Card, Product } from '../lib/shop'
import { canBuy, cardChoices, findVariant, photoOf } from '../lib/variants'
import type { Choices } from '../lib/variants'
import { m } from '../paraglide/messages'
import { getProduct } from '../shop/products.functions'
import { useCart } from './cart-provider'
import { CloseIcon, PlusIcon } from './icons'
import { Photo } from './photo'
import { Strike } from './strike'

/** How long it says that something was added, in milliseconds. */
const showFor = 4000

/**
 * A size appears right where the plus or the last answer was tapped. Nobody means one this soon, in
 * milliseconds: it's the second half of a double tap.
 */
const tooSoon = 300

/** What the strip at the foot of a card's photo is about. */
type Strip =
  | { about: 'choice'; product: Product; choices: Choices; picked: Array<string> }
  | { about: 'color'; option: string; color: string }
  | { about: 'added'; what: string }
  | { about: 'problem'; message: string }

/**
 * Buying from a card in a list. The card only knows the colors: the sizes and what is left of them
 * arrive when the customer asks for them first.
 */
export function useQuickAdd(card: Card, onPhoto: (id: string) => void) {
  const { add } = useCart()
  const [strip, setStrip] = useState<Strip>()
  const [busy, setBusy] = useState(false)
  const known = useRef<Product>(undefined)
  const adding = useRef(false)
  const askedAt = useRef(0)
  /** Counts what was tapped, because only the last one may show something. */
  const latest = useRef(0)

  const ask = (choice: Extract<Strip, { about: 'choice' }>) => {
    askedAt.current = performance.now()
    setStrip(choice)
  }
  const close = () => {
    latest.current++
    setBusy(false)
    setStrip(undefined)
  }

  const buy = async (product: Product, choices: Choices) => {
    const variant = findVariant(product, choices)
    if (!variant || adding.current) return
    const mine = ++latest.current
    adding.current = true
    const refusal = await add(variant.id, 1)
    adding.current = false
    if (refusal) {
      // Something was sold in the meantime: the next tap asks what is left.
      known.current = undefined
      setStrip({ about: 'problem', message: refusal.message })
    } else if (mine === latest.current) {
      setStrip({ about: 'added', what: labels(product, choices).join(', ') })
    }
  }

  /** Asks for what isn't chosen yet. Once everything is, the plus adds it and a color doesn't. */
  const start = async (color: string | undefined, from: 'color' | 'plus') => {
    const mine = ++latest.current
    setBusy(true)
    try {
      const product = (known.current ??= await getProduct({ data: { handle: card.handle } }))
      if (mine !== latest.current) return
      const choices = cardChoices(product, color)
      if (!canBuy(product, choices)) {
        const label = card.colors.find(({ name }) => name === color)?.label
        setStrip(
          label && card.colorOption
            ? { about: 'color', option: card.colorOption.label, color: label }
            : { about: 'problem', message: m.sold_out() },
        )
      } else if (choices.includes(undefined)) {
        ask({ about: 'choice', product, choices, picked: [] })
      } else if (from === 'plus') {
        await buy(product, choices)
      } else {
        setStrip(undefined)
      }
    } catch (error) {
      if (mine !== latest.current) return
      setStrip({ about: 'problem', message: isNotFound(error) ? m.sold_out() : m.offline() })
    } finally {
      setBusy(false)
    }
  }

  const pick = (option: number, value: string) => {
    if (strip?.about !== 'choice' || performance.now() - askedAt.current < tooSoon) return undefined
    const { product, picked } = strip
    const choices = strip.choices.with(option, value)
    const photo = photoOf(product, choices)
    if (photo) onPhoto(photo)
    if (!choices.includes(undefined)) return buy(product, choices)
    const label = product.options[option].values.find(({ name }) => name === value)?.label ?? value
    ask({ ...strip, choices, picked: [...picked, label] })
    return undefined
  }

  return { strip, busy, start, pick, close }
}

const labels = (product: Product, choices: Choices) =>
  product.options.map(
    ({ values }, index) => values.find(({ name }) => name === choices[index])?.label,
  )

/** What it says, also to who can't see it. */
export function stripTitle(strip: Strip) {
  switch (strip.about) {
    case 'choice': {
      const option = strip.product.options[strip.choices.indexOf(undefined)]
      const ask = m.product_choose({ option: withinSentence(option.label) })
      return [...strip.picked, ask].join(' · ')
    }
    case 'color':
      return m.card_color_sold_out({ color: strip.color })
    case 'added':
      return strip.what ? m.card_added({ what: strip.what }) : m.card_added_it()
    case 'problem':
      return strip.message
  }
}

const small = { width: 18, height: 18, strokeWidth: 2 }

interface QuickAddButtonProps extends ComponentProps<typeof Button> {
  title: string
  busy: boolean
}

export function QuickAddButton({ title, busy, ...props }: QuickAddButtonProps) {
  return (
    <Button
      aria-label={m.card_quick_add({ title })}
      // With a mouse it waits until somebody points at the card. A finger can't do that.
      className="absolute right-1 bottom-1 z-10 col-[1/2] row-[1/2] size-11 border-0 bg-transparent p-0 text-ink transition-opacity duration-150 [--ui-ring:var(--ui-primary)] hover:bg-transparent [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/card:opacity-100 [@media(hover:hover)]:group-hover/card:opacity-100"
      {...props}
    >
      <span
        className={`flex size-9 items-center justify-center rounded-full bg-background shadow-[0_1px_3px_rgb(28_35_56/0.2)] ${busy ? 'animate-pulse' : ''}`}
      >
        <PlusIcon {...small} />
      </span>
    </Button>
  )
}

interface QuickAddStripProps {
  strip: Strip
  onPick: (option: number, value: string) => Promise<void> | undefined
  onClose: () => void
}

/** Covers the foot of the photo. In the brand's color it stays linen, so it has colors of its own. */
export function QuickAddStrip({ strip, onPick, onClose }: QuickAddStripProps) {
  const { setOpen } = useCart()
  const self = useRef<HTMLDivElement>(null)
  const id = useId()
  const onTime = useEffectEvent(() => {
    // Somebody with a keyboard is still in it.
    if (!self.current?.querySelector(':focus-visible')) onClose()
  })

  useEffect(() => {
    // What was pressed is gone, for example the plus: go on in here.
    if (document.activeElement === document.body) {
      self.current?.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true })
    }
  }, [strip])
  useEffect(() => {
    if (strip.about !== 'added') return undefined
    const timer = setTimeout(() => onTime(), showFor)
    return () => clearTimeout(timer)
  }, [strip])

  return (
    <div
      ref={self}
      role="group"
      aria-labelledby={id}
      className="absolute inset-x-0 bottom-0 z-10 col-[1/2] row-[1/2] max-h-full overflow-y-auto overscroll-contain rounded-md border border-ink/15 bg-background p-1.5 pt-0 text-ink transition-[translate,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] [--ui-ring:var(--ui-primary)] motion-reduce:transition-none starting:translate-y-6 starting:opacity-0"
    >
      <p
        id={id}
        className="flex min-h-10 items-center py-1.5 pr-9 pl-1.5 text-sm leading-snug font-medium"
      >
        {stripTitle(strip)}
      </p>
      {strip.about === 'choice' && (
        <Values product={strip.product} choices={strip.choices} onPick={onPick} />
      )}
      {strip.about === 'color' && (
        <p className="px-1.5 pb-2 text-sm text-ink/75">
          {m.card_other_color({ option: withinSentence(strip.option) })}
        </p>
      )}
      {strip.about === 'added' && (
        <button
          type="button"
          onClick={() => {
            onClose()
            setOpen(true)
          }}
          className="min-h-11 px-1.5 text-[0.9375rem] font-medium text-primary underline underline-offset-4"
        >
          {m.card_see_cart()}
        </button>
      )}
      <button
        type="button"
        aria-label={m.card_close()}
        onClick={onClose}
        className="absolute top-0 right-0 flex h-10 w-10 items-center justify-center rounded-md"
      >
        <CloseIcon {...small} />
      </button>
    </div>
  )
}

/** The values of the first option that isn't chosen yet. */
function Values({
  product,
  choices,
  onPick,
}: {
  product: Product
  choices: Choices
  onPick: QuickAddStripProps['onPick']
}) {
  const index = choices.indexOf(undefined)
  const { values, display } = product.options[index]
  const photos = values.map(({ name }) =>
    display === 'image' ? photoOf(product, choices.with(index, name)) : null,
  )
  const inPhotos = photos.some(Boolean)
  return (
    <div
      className={`grid gap-1 text-[0.9375rem] ${inPhotos ? 'grid-cols-[repeat(auto-fill,minmax(max(2.75rem,22%),1fr))]' : 'text-columns [--least:2.1875rem] [--room:0.75rem]'}`}
      style={lettersOf(values, 12)}
    >
      {values.map(({ name, label }, at) => {
        const sold = !canBuy(product, choices.with(index, name))
        const photo = photos[at]
        return (
          <Button
            key={name}
            aria-label={sold ? `${label}, ${m.product_sold_out()}` : label}
            title={label}
            disabled={sold}
            onClick={() => onPick(index, name)}
            className={`relative h-auto min-h-11 min-w-0 overflow-hidden rounded-sm border-0 bg-tile px-1 py-1 leading-tight font-medium text-balance wrap-anywhere whitespace-normal text-ink transition-[background-color,scale] duration-150 hover:bg-ink/15 active:scale-[0.97] data-disabled:bg-transparent data-disabled:text-ink/70 data-disabled:opacity-100 data-pending:bg-primary data-pending:text-primary-foreground motion-reduce:active:scale-100 ${inPhotos ? 'text-xs' : 'text-[0.9375rem]'}`}
          >
            {photo ? (
              <span className="aspect-4/5 w-full">
                <Photo id={photo} alt="" />
              </span>
            ) : (
              label
            )}
            {sold && <Strike edged={!!photo} className="inset-0" />}
          </Button>
        )
      })}
    </div>
  )
}
