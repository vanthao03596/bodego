import { useLocation } from '@tanstack/react-router'
import { Toggle } from '@ui-sdk/react/toggle'

import { MOST, writeHandles } from '../lib/compare'
import { useCompared } from '../lib/use-compared'
import type { Chosen } from '../lib/use-compared'
import { m } from '../paraglide/messages'
import { ButtonLink, buttonLook, iconLook } from './button'
import { CheckIcon, CloseIcon, PlusIcon } from './icons'
import { Photo } from './photo'

/** Adds a product to the ones to compare, or takes it away. */
export function CompareToggle({
  product,
  className = '',
}: {
  product: Chosen
  className?: string
}) {
  const { chosen, full, setChosen } = useCompared()
  const on = chosen.some(({ handle }) => handle === product.handle)
  const Icon = on ? CheckIcon : PlusIcon
  return (
    <Toggle
      pressed={on}
      disabled={full && !on}
      aria-label={m.compare_add({ title: product.title })}
      onPressedChange={() =>
        setChosen(
          on
            ? chosen.filter(({ handle }) => handle !== product.handle)
            : // Only this much is kept: a product may bring more with it.
              [
                ...chosen,
                { handle: product.handle, title: product.title, imageId: product.imageId },
              ],
        )
      }
      className={buttonLook(
        'outline',
        `w-auto data-pressed:border-ink data-pressed:bg-background data-pressed:text-foreground ${className}`,
      )}
    >
      <Icon width={18} height={18} />
      {m.compare_button()}
    </Toggle>
  )
}

/** On a card in a list. Only there once something was chosen, so that lists stay calm. */
export function CardCompare({ product }: { product: Chosen }) {
  const { chosen } = useCompared()
  if (chosen.length === 0) return null
  return <CompareToggle product={product} className="min-h-11 w-auto self-start px-3 text-sm" />
}

/** What was chosen so far, at the bottom of the pages with lists. */
export function CompareBar() {
  const { chosen, setChosen } = useCompared()
  const path = useLocation({ select: ({ pathname }) => pathname })
  // The product page has its own button, and a bar to buy at the bottom.
  const elsewhere = /^\/(so-sanh|dat-hang|don-hang|san-pham\/.)/.test(path)
  if (chosen.length === 0 || elsewhere) return null
  return (
    <section
      aria-label={m.compare_chosen()}
      className="sticky bottom-0 z-10 border-t border-border bg-background pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
    >
      <div className="shell flex items-center gap-3">
        <ul className="flex min-w-0 flex-1 gap-2">
          {chosen.map(({ handle, title, imageId }) => (
            <li key={handle} className="h-12 w-10 overflow-hidden rounded-sm bg-tile">
              <Photo id={imageId} alt={title} />
            </li>
          ))}
          <li className="hidden self-center text-sm text-muted-foreground sm:block">
            {chosen.length < MOST ? m.compare_most({ most: MOST }) : m.compare_full({ most: MOST })}
          </li>
        </ul>
        {chosen.length > 1 ? <CompareLink /> : <p className="text-sm">{m.compare_needs_more()}</p>}
        <button
          type="button"
          aria-label={m.compare_clear()}
          onClick={() => setChosen([])}
          className={`${iconLook} -mr-2.5`}
        >
          <CloseIcon />
        </button>
      </div>
    </section>
  )
}

/** Opens the page with everything that was chosen. */
export function CompareLink({
  look,
  className,
}: {
  look?: 'solid' | 'outline'
  className?: string
}) {
  const { chosen } = useCompared()
  return (
    <ButtonLink
      to="/so-sanh"
      search={{ sp: writeHandles(chosen.map(({ handle }) => handle)) }}
      look={look}
      className={className}
    >
      {m.compare_open({ count: chosen.length })}
    </ButtonLink>
  )
}

/** On the page of a product, after one was chosen: what to do next. */
export function CompareNext({ slug }: { slug: string | null }) {
  const { chosen } = useCompared()
  if (chosen.length === 0) return null
  if (chosen.length > 1) return <CompareLink look="outline" className="flex-1 whitespace-nowrap" />
  const look = 'flex-1 whitespace-nowrap'
  return slug ? (
    <ButtonLink look="outline" to="/danh-muc/$slug" params={{ slug }} className={look}>
      {m.compare_choose_more()}
    </ButtonLink>
  ) : (
    <ButtonLink look="outline" to="/san-pham" className={look}>
      {m.compare_choose_more()}
    </ButtonLink>
  )
}
