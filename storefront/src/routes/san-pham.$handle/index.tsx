import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '@ui-sdk/react/accordion'
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { Button } from '../../components/button'
import { CompareNext, CompareToggle } from '../../components/compare'
import { useCart } from '../../components/cart-provider'
import { CashIcon, SwapIcon, TruckIcon } from '../../components/icons'
import { ProductCard, cardGrid } from '../../components/product-card'
import { strong } from '../../components/strong'
import { beforeStop } from '../../lib/dates'
import { howLong, percentOff, withinSentence } from '../../lib/format'
import { moneyOf } from '../../lib/money'
import { gently } from '../../lib/motion'
import { payBy } from '../../lib/payment'
import { publicPath } from '../../lib/addresses'
import { pageHead } from '../../lib/head'
import type { Product, Shop } from '../../lib/shop'
import { useDates, useMoney, useShop } from '../../lib/use-shop'
import {
  canBuy,
  choose,
  describeLook,
  findVariant,
  firstChoices,
  hasSeveralPhotos,
  lacksPhotos,
  photosOf,
} from '../../lib/variants'
import { m } from '../../paraglide/messages'
import { getProduct } from '../../shop/products.functions'
import { Gallery } from './-components/gallery'
import { OptionPicker } from './-components/option-picker'
import { SpecTable } from './-components/spec-table'

export const Route = createFileRoute('/san-pham/$handle/')({
  validateSearch: z.object({
    /** The variant to show, for links from the cart. */
    v: z.number().int().optional().catch(undefined),
    /** The color to show, for links from a card. One that is called 501 arrives as a number. */
    mau: z.coerce.string().max(200).optional().catch(undefined),
  }),
  loader: ({ params }) => getProduct({ data: { handle: params.handle } }),
  head: ({ matches, loaderData: product, params }) => {
    const image = product?.images.at(0)
    return pageHead(matches, {
      title: product?.title,
      path: `/san-pham/${params.handle}`,
      description: product && plainText(product.description).slice(0, 160),
      image: image && `/images/${image.id}`,
    })
  },
  component: ProductPage,
})

const plainText = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll(/&nbsp;|\s+/g, ' ')
    .replaceAll('&amp;', '&')
    .trim()

function ProductPage() {
  const product = Route.useLoaderData()
  const { v, mau } = Route.useSearch()
  // Another product, or another variant from the cart, starts the choices over.
  return <Details key={`${product.id}-${v}-${mau}`} product={product} asked={v} color={mau} />
}

function Details({ product, asked, color }: { product: Product; asked?: number; color?: string }) {
  const { shop, site } = useShop()
  const { arrival } = useDates()
  const { formatMoney, formatFee, formatDelivery } = useMoney()
  const { add, setOpen } = useCart()
  const router = useRouter()
  const [choices, setChoices] = useState(() => firstChoices(product, asked, color))
  /** Whether to say that an option has to be chosen first. */
  const [reminded, setReminded] = useState(false)
  /** Why the shop didn't put it into the cart. */
  const [refusal, setRefusal] = useState<string>()
  const options = useRef<HTMLDivElement>(null)

  const variant = findVariant(product, choices)
  const missing = product.options.findIndex((_, index) => choices[index] === undefined)
  // Everything is gone, or every size of the chosen color is.
  const soldOut = !canBuy(product, choices)
  const prices = product.variants.map((one) => one.price)
  const price = variant?.price ?? Math.min(...prices)
  const before = variant
    ? variant.compareAtPrice
    : (product.variants.find((one) => one.price === price)?.compareAtPrice ?? null)
  const from = !variant && Math.max(...prices) > price

  const pick = (option: number, value: string) => {
    setReminded(false)
    setRefusal(undefined)
    setChoices((now) => choose(product, now, option, value))
  }
  const buy = async () => {
    if (!variant) {
      // The bar at the bottom of a phone can be far from the sizes: go there.
      const group = options.current?.children[missing]
      group?.scrollIntoView({ block: 'nearest', behavior: gently() })
      group?.querySelector<HTMLElement>('[role="radio"], button')?.focus({ preventScroll: true })
      setReminded(true)
      return
    }
    const refused = await add(variant.id, 1)
    setRefusal(refused?.message)
    if (!refused) setOpen(true)
    // Something was sold in the meantime: show what is left.
    else if (refused.status === 409) await router.invalidate()
  }
  const label = soldOut
    ? m.sold_out()
    : missing >= 0
      ? m.product_choose({ option: withinSentence(product.options[missing].label) })
      : m.product_add()
  const buyButton = (className: string) => (
    <Button onClick={buy} disabled={soldOut} className={className}>
      {label}
    </Button>
  )
  const alert = (text: string, className = '') => (
    <p role="alert" className={`text-sm font-medium text-sale ${className}`}>
      {text}
    </p>
  )
  const few = variant && variant.available > 0 && variant.available <= 3 && (
    <p className="text-sm font-medium text-sale">{m.product_left({ count: variant.available })}</p>
  )
  const noteOn = (option: number) => {
    if (reminded && option === missing) {
      const { label: name } = product.options[option]
      return alert(m.product_choose_first({ option: withinSentence(name) }))
    }
    return option === product.options.length - 1 && few
  }
  const way = shop.deliveries.at(0)
  const when = way && arrival(way)

  return (
    <>
      <main className="pb-10 md:pt-6 md:pb-16">
        <script
          type="application/ld+json"
          // Everything in it is JSON, and "<" can't end the script.
          dangerouslySetInnerHTML={{ __html: structuredData(product, site.url, shop) }}
        />
        {product.category && product.categorySlug && (
          <nav aria-label={m.product_breadcrumb()} className="shell mb-3 hidden text-sm md:block">
            <Link
              to="/danh-muc/$slug"
              params={{ slug: product.categorySlug }}
              className="text-muted-foreground hover:underline"
            >
              {product.category}
            </Link>
          </nav>
        )}
        <div className="md:shell md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] md:items-start md:gap-10">
          <Gallery
            title={product.title}
            images={photosOf(product, choices)}
            several={hasSeveralPhotos(product)}
            note={
              lacksPhotos(product, choices) &&
              m.card_no_photo({ what: describeLook(product, choices) })
            }
          />
          <div className="shell flex flex-col gap-6 pt-5 md:sticky md:top-24 md:px-0 md:pt-0">
            <div>
              <h1 className="text-[1.875rem] md:text-[clamp(1.875rem,3.1vw,2.625rem)]">
                {product.title}
              </h1>
              <p aria-live="polite" className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
                <span className={`text-[1.375rem] font-medium ${before ? 'text-sale' : ''}`}>
                  {from && <span className="text-base font-normal">{m.from()} </span>}
                  {formatMoney(price)}
                </span>
                {before && percentOff(price, before) > 0 && (
                  <>
                    <s className="text-muted-foreground">
                      <span className="sr-only">{m.price_before()} </span>
                      {formatMoney(before)}
                    </s>
                    <span className="text-sm font-medium text-sale">
                      -{percentOff(price, before)}%
                    </span>
                  </>
                )}
              </p>
              {shop.taxAdded && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {m.product_tax_added({ name: shop.taxName })}
                </p>
              )}
            </div>
            {product.options.length > 0 && (
              <div ref={options} className="flex flex-col gap-6">
                {product.options.map((option, index) => (
                  <OptionPicker
                    key={option.name}
                    product={product}
                    choices={choices}
                    index={index}
                    note={noteOn(index)}
                    onPick={(value) => pick(index, value)}
                  />
                ))}
              </div>
            )}
            {product.options.length === 0 && few}
            <div className="hidden gap-2 md:grid">
              {buyButton('')}
              {refusal && alert(refusal)}
            </div>
            <div className="flex flex-wrap gap-2">
              <CompareToggle
                product={{ ...product, imageId: product.images.at(0)?.id ?? null }}
                className="flex-1 whitespace-nowrap"
              />
              <CompareNext slug={product.categorySlug} />
            </div>
            <ul className="flex flex-col gap-3 text-[0.9375rem]">
              {way && (
                <Fact icon={<TruckIcon width={20} height={20} />}>
                  {when ? (
                    <ParaglideMessage
                      message={m.product_arrival}
                      inputs={{ when: beforeStop(when) }}
                      markup={{ strong }}
                    />
                  ) : (
                    m.product_delivers()
                  )}{' '}
                  {m.product_fee({ fee: formatDelivery(way) })}
                </Fact>
              )}
              {shop.returnDays > 0 && (
                <Fact icon={<SwapIcon width={20} height={20} />}>
                  {m.promises_returns({ days: shop.returnDays })}
                </Fact>
              )}
              {shop.paymentMethods.length > 0 && (
                <Fact icon={<CashIcon width={20} height={20} />}>{payBy(shop.paymentMethods)}</Fact>
              )}
            </ul>
            <Accordion multiple defaultValue={['mo-ta', 'thong-so']} className="border-0">
              {product.description && (
                <Fold value="mo-ta" title={m.product_description()}>
                  {/* The API only keeps harmless tags. */}
                  <div
                    className="prose"
                    dangerouslySetInnerHTML={{ __html: product.description }}
                  />
                </Fold>
              )}
              {product.specs.length > 0 && (
                <Fold value="thong-so" title={m.specs()}>
                  <SpecTable groups={product.specs} />
                </Fold>
              )}
              <Fold value="giao-hang" title={m.product_delivery_and_returns()}>
                <div className="prose">
                  <ul>
                    {shop.deliveries.map((one) => (
                      <li key={one.name}>
                        {one.name}: {formatFee(one.price)}
                        {howLong(one) && `, ${howLong(one)}`}
                      </li>
                    ))}
                    {shop.returnDays > 0 && <li>{m.product_returns({ days: shop.returnDays })}</li>}
                  </ul>
                  <p>
                    <Link
                      to="/chinh-sach/$page"
                      params={{ page: 'doi-tra' }}
                      className="text-primary underline"
                    >
                      {m.product_how_to_return()}
                    </Link>
                  </p>
                </div>
              </Fold>
            </Accordion>
          </div>
        </div>
        {product.related.length > 0 && (
          <section className="shell mt-10 md:mt-16">
            <h2 className="heading mb-4 text-[1.625rem] md:mb-5 md:text-[2.125rem]">
              {m.product_related()}
            </h2>
            <ul className={cardGrid}>
              {product.related.map((other) => (
                <li key={other.id}>
                  <ProductCard product={other} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <section
        aria-label={m.product_buy()}
        className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-background px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:hidden"
      >
        {/* Above the button: the bar grows upwards and the button stays under the thumb. */}
        {refusal && alert(refusal, 'basis-full')}
        <p className="shrink-0 text-lg font-medium">{formatMoney(price)}</p>
        {buyButton('min-w-40 flex-1')}
      </section>
    </>
  )
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 text-primary">{icon}</span>
      <span>{children}</span>
    </li>
  )
}

function Fold({ value, title, children }: { value: string; title: string; children: ReactNode }) {
  return (
    <AccordionItem value={value} className="border-0 border-t border-border">
      <AccordionHeader aria-level={2}>
        <AccordionTrigger className="min-h-13 text-base font-medium">{title}</AccordionTrigger>
      </AccordionHeader>
      <AccordionPanel>
        <div className="pb-4 text-base">{children}</div>
      </AccordionPanel>
    </AccordionItem>
  )
}

/** What Google needs to show the price and stock in its results. */
function structuredData(product: Product, url: string, shop: Shop) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: plainText(product.description),
    image: url ? product.images.map((image) => `${url}/images/${image.id}`) : undefined,
    offers: product.variants.map((variant) => ({
      '@type': 'Offer',
      name:
        variant.optionValues
          .map(
            (own, index) => product.options[index].values.find(({ name }) => name === own)?.label,
          )
          .join(' / ') || undefined,
      price: moneyOf(shop).plainMoney(variant.price),
      priceCurrency: shop.currency,
      availability: `https://schema.org/${variant.available === 0 ? 'OutOfStock' : 'InStock'}`,
      url: url ? `${url}${publicPath(`/san-pham/${product.handle}`)}?v=${variant.id}` : undefined,
    })),
  }
  return JSON.stringify(data).replaceAll('<', String.raw`\u003c`)
}
