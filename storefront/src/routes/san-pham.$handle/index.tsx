import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { z } from 'zod'

import { Button } from '../../components/button'
import { CompareNext, CompareToggle } from '../../components/compare'
import { useCart } from '../../components/cart-provider'
import { ProductCard, cardGrid } from '../../components/product-card'
import { withinSentence } from '../../lib/format'
import { moneyOf } from '../../lib/money'
import { gently } from '../../lib/motion'
import { publicPath } from '../../lib/addresses'
import { pageHead } from '../../lib/head'
import type { Product, Shop } from '../../lib/shop'
import { textHtml } from '../../lib/article'
import { useShop } from '../../lib/use-shop'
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
import { CustomerReviews } from './-components/customer-reviews'
import { Alert, Fold, Frame } from './-components/frame'
import { Gallery } from './-components/gallery'
import { OptionPicker } from './-components/option-picker'
import { Score } from './-components/score'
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
  const few = variant && variant.available > 0 && variant.available <= 3 && (
    <p className="text-sm font-medium text-sale">{m.product_left({ count: variant.available })}</p>
  )
  const noteOn = (option: number) => {
    if (reminded && option === missing) {
      const { label: name } = product.options[option]
      return <Alert>{m.product_choose_first({ option: withinSentence(name) })}</Alert>
    }
    return option === product.options.length - 1 && few
  }

  return (
    <Frame
      category={
        product.category &&
        product.categorySlug && (
          <Link
            to="/danh-muc/$slug"
            params={{ slug: product.categorySlug }}
            className="text-muted-foreground hover:underline"
          >
            {product.category}
          </Link>
        )
      }
      gallery={
        <Gallery
          title={product.title}
          images={photosOf(product, choices)}
          several={hasSeveralPhotos(product)}
          note={
            lacksPhotos(product, choices) &&
            m.card_no_photo({ what: describeLook(product, choices) })
          }
        />
      }
      title={product.title}
      score={
        product.reviews.count > 0 && (
          <Score rating={product.reviews.average} reviewCount={product.reviews.count} />
        )
      }
      price={{ now: price, before, from }}
      options={
        product.options.length > 0 ? (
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
        ) : (
          few
        )
      }
      buy={(className) => (
        <Button onClick={buy} disabled={soldOut} className={className}>
          {label}
        </Button>
      )}
      refusal={refusal}
      compare={
        <>
          <CompareToggle
            product={{ ...product, imageId: product.images.at(0)?.id ?? null }}
            className="flex-1 whitespace-nowrap"
          />
          <CompareNext slug={product.categorySlug} />
        </>
      }
      about={
        <>
          {product.description && (
            <Fold value="mo-ta" title={m.product_description()}>
              {/* The API only keeps harmless tags. */}
              <div
                className="prose"
                dangerouslySetInnerHTML={{ __html: textHtml(product.description, site.url) }}
              />
            </Fold>
          )}
          {product.specs.length > 0 && (
            <Fold value="thong-so" title={m.specs()}>
              <SpecTable groups={product.specs} />
            </Fold>
          )}
        </>
      }
    >
      <script
        type="application/ld+json"
        // Everything in it is JSON, and "<" can't end the script.
        dangerouslySetInnerHTML={{ __html: structuredData(product, site.url, shop) }}
      />
      <CustomerReviews product={product} />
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
    </Frame>
  )
}

/** What Google needs to show the price, the stock and the stars in its results. */
function structuredData(product: Product, url: string, shop: Shop) {
  const { reviews } = product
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
    ...(reviews.count > 0 && {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: reviews.average,
        reviewCount: reviews.count,
      },
      review: reviews.items.map(({ rating, author, at, body }) => ({
        '@type': 'Review',
        reviewRating: { '@type': 'Rating', ratingValue: rating },
        author: { '@type': 'Person', name: author || m.reviews_nameless() },
        datePublished: at.slice(0, 10),
        reviewBody: body || undefined,
      })),
    }),
  }
  return JSON.stringify(data).replaceAll('<', String.raw`\u003c`)
}
