import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Toggle } from '@ui-sdk/react/toggle'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { z } from 'zod'

import { ButtonLink, buttonLook, iconLook } from '../components/button'
import { CheckIcon, CloseIcon, PlusIcon } from '../components/icons'
import { Photo } from '../components/photo'
import { MOST, compare, readHandles, writeHandles } from '../lib/compare'
import type { Compared } from '../lib/compare'
import { pageHead } from '../lib/head'
import { useCompared } from '../lib/use-compared'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { getCompared } from '../shop/products.functions'

export const Route = createFileRoute('/so-sanh')({
  validateSearch: z.object({
    /** The products, such as "ao-thun~ao-polo". */
    sp: z.string().optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ handles: readHandles(search.sp) }),
  loader: ({ deps }) => getCompared({ data: deps }),
  head: ({ matches }) =>
    pageHead(matches, { title: m.compare_title(), path: '/so-sanh', hidden: true }),
  component: ComparePage,
})

function ComparePage() {
  const { locale } = useShop().shop
  const products = Route.useLoaderData()
  const navigate = useNavigate()
  const { setChosen } = useCompared()
  const [onlyDifferent, setOnlyDifferent] = useState(false)

  const groups = compare(products, locale)
  const same = groups.some(({ rows }) => rows.some((row) => row.same))
  const shown = groups
    .map(({ name, rows }) => ({ name, rows: rows.filter((row) => !onlyDifferent || !row.same) }))
    .filter(({ rows }) => rows.length > 0)

  /** The link may have come from someone else, so what's on the page counts. */
  const keep = (left: ReadonlyArray<Compared>) =>
    setChosen(
      left.map(({ handle, title, images }) => ({
        handle,
        title,
        imageId: images.at(0)?.id ?? null,
      })),
    )
  const remove = (handle: string) => {
    const left = products.filter((one) => one.handle !== handle)
    keep(left)
    void navigate({
      to: '/so-sanh',
      search: { sp: writeHandles(left.map((one) => one.handle)) },
      replace: true,
      resetScroll: false,
    })
  }
  const slug = products.at(0)?.categorySlug
  const more = {
    onClick: () => keep(products),
    className: buttonLook('outline'),
    children: (
      <>
        <PlusIcon width={18} height={18} />
        {m.compare_add_product()}
      </>
    ),
  }

  return (
    <main className="shell flex flex-col gap-5 pt-6 pb-14 md:pt-8">
      <h1 className="text-3xl md:text-4xl">{m.compare_title()}</h1>
      {products.length === 0 ? (
        <div className="flex flex-col items-start gap-4 py-4">
          <p>{m.compare_nothing()}</p>
          <ButtonLink look="outline" to="/san-pham">
            {m.see_all_products()}
          </ButtonLink>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {products.length < MOST &&
              (slug ? (
                <Link to="/danh-muc/$slug" params={{ slug }} {...more} />
              ) : (
                <Link to="/san-pham" {...more} />
              ))}
            {products.length > 1 && same && (
              <Toggle
                pressed={onlyDifferent}
                onPressedChange={setOnlyDifferent}
                className={buttonLook(
                  'outline',
                  'w-auto data-pressed:border-primary data-pressed:bg-primary data-pressed:text-primary-foreground',
                )}
              >
                {onlyDifferent && <CheckIcon width={18} height={18} />}
                {m.compare_only_different()}
              </Toggle>
            )}
          </div>
          {/* The rows are grids, which takes away what a table says to a screen reader. */}
          <div
            role="table"
            aria-label={m.compare_title()}
            style={{ '--products': products.length } as CSSProperties}
          >
            <div role="row" className={row}>
              <span role="columnheader" className="max-md:hidden">
                <span className="sr-only">{m.specs()}</span>
              </span>
              {products.map(({ handle, title, images }) => (
                <div key={handle} role="columnheader" className="relative min-w-0">
                  <Link
                    to="/san-pham/$handle"
                    params={{ handle }}
                    state={{ product: { title, imageId: images.at(0)?.id ?? null } }}
                    aria-label={title}
                    className="block aspect-4/5 max-h-72 w-full overflow-hidden rounded-md bg-tile"
                  >
                    <Photo id={images.at(0)?.id ?? null} alt="" size="card" first />
                  </Link>
                  <button
                    type="button"
                    aria-label={m.compare_remove({ title })}
                    onClick={() => remove(handle)}
                    className={`${iconLook} absolute top-1 right-1 bg-background/90!`}
                  >
                    <CloseIcon width={18} height={18} />
                  </button>
                </div>
              ))}
            </div>
            <div
              role="row"
              className={`${row} sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-10 border-b border-border bg-background py-2.5 md:top-[calc(4.5rem+env(safe-area-inset-top,0px))]`}
            >
              <span
                role="rowheader"
                className="self-end text-sm text-muted-foreground max-md:sr-only"
              >
                {m.compare_price()}
              </span>
              {products.map((product) => (
                <div key={product.handle} role="cell" className="min-w-0">
                  <Link
                    to="/san-pham/$handle"
                    params={{ handle: product.handle }}
                    state={{
                      product: { title: product.title, imageId: product.images.at(0)?.id ?? null },
                    }}
                    className="line-clamp-2 text-sm leading-snug hover:underline md:text-base"
                  >
                    {product.title}
                  </Link>
                  <Price product={product} />
                </div>
              ))}
            </div>
            {shown.map(({ name, rows }) => (
              <div key={name} role="rowgroup" aria-label={name}>
                <div role="row">
                  <div role="rowheader" className="pt-6 pb-1 font-medium">
                    {name}
                  </div>
                </div>
                {rows.map(({ name: spec, texts }) => (
                  <div
                    key={spec}
                    role="row"
                    className={`${row} gap-y-1 border-b border-border py-3 text-sm`}
                  >
                    <span
                      role="rowheader"
                      className="text-muted-foreground max-md:col-span-full max-md:text-xs"
                    >
                      {spec}
                    </span>
                    {texts.map((text, index) => (
                      <span
                        key={products[index].handle}
                        role="cell"
                        className="min-w-0 break-words whitespace-pre-line"
                      >
                        {text || (
                          <>
                            <span aria-hidden="true">–</span>
                            <span className="sr-only">{m.compare_unknown()}</span>
                          </>
                        )}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {shown.length === 0 && (
            <p>{onlyDifferent ? m.compare_all_same() : m.compare_no_specs()}</p>
          )}
        </>
      )}
    </main>
  )
}

/** On a phone the name of a spec is above what the products say, so that three fit. */
const row =
  'grid grid-cols-[repeat(var(--products),minmax(0,1fr))] gap-x-3 md:grid-cols-[11rem_repeat(var(--products),minmax(0,18rem))] md:gap-x-6'

function Price({ product: { variants } }: { product: Compared }) {
  const { formatMoney } = useMoney()
  const prices = variants.map(({ price }) => price)
  const price = Math.min(...prices)
  if (variants.every(({ available }) => available === 0)) {
    return (
      <p className="font-medium">
        <Amount>{formatMoney(price)}</Amount>{' '}
        <span className="block text-sm font-normal">{m.sold_out()}</span>
      </p>
    )
  }
  return (
    <p className="font-medium">
      {Math.max(...prices) > price && <span className="font-normal">{m.from()} </span>}
      <Amount>{formatMoney(price)}</Amount>
    </p>
  )
}

/** A third of a phone has room for a hundred million, but not in the size of the text. */
const Amount = ({ children }: { children: string }) => (
  <span className="whitespace-nowrap max-md:text-[0.9375rem]">{children}</span>
)
