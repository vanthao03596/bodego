import { Link, linkOptions } from '@tanstack/react-router'
import type { ReactElement } from 'react'

import { categoriesOf, collectionOf, isEmpty } from '../lib/home'
import type { Block, Card, Page, Place, Shelf } from '../lib/shop'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { Article, articleColumn } from './article'
import { Banners, panel } from './banners'
import type { Paging } from './banners'
import { Bar } from './bar'
import { ButtonLink } from './button'
import { Countdown } from './countdown'
import { Photo } from './photo'
import { CardSkeleton, ProductCard, cardGrid } from './product-card'
import { Promises } from './promises'
import { Questions } from './questions'
import { Reviews } from './reviews'
import { VideoBlock } from './video'
import { PictureWords, Words } from './words'

export const homeLook = 'flex flex-col gap-9 pb-10 md:gap-14 md:pb-14'

export function Home({ blocks }: { blocks: Array<Block> }) {
  return (
    <main className={homeLook}>
      <h1 className="sr-only">{useShop().site.name}</h1>
      <Blocks blocks={blocks} />
    </main>
  )
}

/** A page of the shop's own. */
export function OwnPage({ page: { title, showTitle, blocks } }: { page: Page }) {
  return (
    <main className={homeLook}>
      {showTitle ? (
        <PageTitle over={blocks.at(0)}>{title}</PageTitle>
      ) : (
        <h1 className="sr-only">{title}</h1>
      )}
      <Blocks blocks={blocks} below={showTitle} />
    </main>
  )
}

export function PageTitle({ children, over }: { children: string; over?: Block }) {
  return (
    <h1
      // Starts where the first block does.
      className={`${over?.type === 'article' || over?.type === 'questions' ? articleColumn : 'shell'} -mb-3 pt-5 text-[2.125rem] text-balance md:-mb-5 md:pt-8 md:text-[clamp(2.75rem,4.2vw,3.5rem)]`}
    >
      {children}
    </h1>
  )
}

/** What staff put together. Until their products have arrived, there are bars in their place. */
function Blocks({ blocks, below }: { blocks: Array<Block>; below?: boolean }) {
  const { shop } = useShop()
  return blocks
    .filter((block) => !isEmpty(block, shop))
    .map((block, index) => (
      <HomeBlock key={block.id} block={block} first={index === 0} below={below} />
    ))
}

interface HomeBlockProps {
  /** One that isn't empty. */
  block: Block
  /** At the top, so its photos shouldn't wait. */
  first: boolean
  /** The title of the page is above it. */
  below?: boolean
  /** Of its banners, questions or reviews, for who wants to go through them from outside. */
  paging?: Paging
}

export function HomeBlock(props: HomeBlockProps) {
  const { type, look } = props.block
  const isPanel =
    type === 'banner' ||
    type === 'collection' ||
    type === 'countdown' ||
    (type === 'products' && look === 'band')
  if (!props.first || props.below || isPanel) return <Content {...props} />
  // The header leaves no room for it, as it's right above a panel otherwise.
  return (
    <div className="pt-6 md:pt-8">
      <Content {...props} />
    </div>
  )
}

function Content({ block, first, paging }: HomeBlockProps) {
  const { shop } = useShop()
  switch (block.type) {
    case 'banner':
      return <Banners banners={block.banners} first={first} {...paging} />
    case 'collection': {
      const place = collectionOf(block, shop)
      return place && <Collection place={place} shelf={block.shelf} first={first} />
    }
    case 'categories':
      return <Categories places={categoriesOf(block, shop)} />
    case 'products':
      return <Products block={block} />
    case 'promises':
      return <Promises shop={shop} />
    case 'picture':
      return <PictureWords block={block} first={first} />
    case 'text':
      return <Words block={block} />
    case 'article':
      return <Article block={block} first={first} />
    case 'video':
      return <VideoBlock block={block} first={first} />
    case 'questions':
      return <Questions block={block} open={paging?.page} />
    case 'reviews':
      return <Reviews block={block} shown={paging?.page} />
    case 'countdown':
      return <Countdown block={block} />
  }
}

function Categories({ places }: { places: Array<Place> }) {
  return (
    <nav aria-label={m.home_categories()} className="shell">
      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4 md:gap-x-4">
        {places.map((place) => (
          <li key={place.slug}>
            <Link
              to="/danh-muc/$slug"
              params={{ slug: place.slug }}
              className="group flex flex-col gap-2.5 rounded-md"
            >
              <span className="block aspect-square overflow-hidden rounded-md bg-tile transition-[scale] duration-150 ease-out *:object-top motion-safe:group-active:scale-[0.985]">
                <Photo id={place.imageId} alt="" size="card" />
              </span>
              <span className="heading text-xl group-hover:underline md:text-[1.375rem]">
                {place.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** What a list of products is called by itself, and where all of them are. */
function about(source: Block['source'], place?: Place) {
  if (place) {
    return {
      name: place.title,
      all: linkOptions({ to: '/bo-suu-tap/$handle', params: { handle: place.slug } }),
    }
  }
  return source === 'newest'
    ? { name: m.home_newest(), all: linkOptions({ to: '/san-pham', search: { sap: 'moi' } }) }
    : { name: m.home_popular(), all: linkOptions({ to: '/san-pham' }) }
}

function Products({ block }: { block: Block }) {
  const { shop } = useShop()
  const { name, all } = about(block.source, collectionOf(block, shop))
  const title = block.title || name
  const cards = cardsOf(block.shelf?.items, block.count)
  if (block.look === 'band') return <Band title={title} all={all} cards={cards} />
  return (
    <section className="shell">
      <div className="mb-3 flex items-baseline justify-between gap-3 md:mb-5">
        <h2 className="heading min-w-0 text-[1.75rem] md:text-[2.125rem]">{title}</h2>
        <Link
          {...all}
          className="flex min-h-11 pressable items-center text-[0.9375rem] font-medium whitespace-nowrap underline underline-offset-4"
        >
          {m.home_see_all()}
        </Link>
      </div>
      <ul className={cardGrid}>
        {cards.map((card) => (
          <li key={card.key}>{card}</li>
        ))}
      </ul>
    </section>
  )
}

/** The products, or as many places for them. */
const cardsOf = (products: Array<Card> | undefined, count: number) =>
  products
    ? products.map((product) => <ProductCard key={product.id} product={product} />)
    : Array.from({ length: count }, (_, index) => <CardSkeleton key={index} />)

interface BandProps {
  title: string
  all: ReturnType<typeof about>['all']
  cards: Array<ReactElement>
}

function Band({ title, all, cards }: BandProps) {
  return (
    <section
      className={`${panel} overflow-hidden rounded-lg on-brand bg-(image:--band-image) bg-cover bg-center p-4 md:flex md:items-center md:gap-10 md:p-12`}
    >
      <div className="mb-4 flex items-center justify-between gap-4 md:mb-0 md:min-w-0 md:flex-1 md:flex-col md:items-start md:gap-5">
        <h2 className="heading min-w-0 text-[1.75rem] md:text-[clamp(2rem,3.8vw,3.25rem)]">
          {title}
        </h2>
        <ButtonLink look="light" className="shrink-0 whitespace-nowrap" {...all}>
          {m.home_see_all()}
        </ButtonLink>
      </div>
      {/* On a phone the next one looks around the corner. */}
      <ul className="strip snap-x gap-3 md:mx-0 md:grid md:flex-[2.2] md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0">
        {cards.map((card) => (
          <li key={card.key} className="w-40 shrink-0 snap-start md:w-auto">
            {card}
          </li>
        ))}
      </ul>
    </section>
  )
}

interface CollectionProps {
  place: Place
  shelf: Shelf | null
  first: boolean
}

function Collection({ place, shelf, first }: CollectionProps) {
  const { currencyDigits } = useShop().shop
  const { formatMoney } = useMoney()
  const range = (count: number, price: number) =>
    m.home_range({ products: m.products({ count }), from: formatMoney(price) })
  // Until it's known, 100.000đ or $100.00, which take as much room as most prices.
  const usual = currencyDigits > 0 ? 100 * 10 ** currencyDigits : 100_000
  const photos: Array<ReactElement | undefined> = shelf
    ? shelf.items.map((product, index) => (
        <Photo
          key={product.id}
          id={product.imageId}
          alt={product.imageAlt || product.title}
          size="half"
          // A phone doesn't show the other one, and doesn't load it as long as it can wait.
          first={first && index === 0}
        />
      ))
    : [undefined, undefined]
  return (
    <section
      className={`${panel} flex flex-col overflow-hidden rounded-lg bg-hero [--photo:clamp(16rem,32vw,33.5rem)] md:min-h-[calc(var(--photo)*5/4)] md:flex-row-reverse`}
    >
      <div className="flex shrink-0">
        {photos.map((photo, index) => (
          <div
            key={photo?.key ?? index}
            // A phone has room for one.
            className={`aspect-5/6 w-full md:aspect-auto md:w-(--photo) ${index > 0 ? 'max-md:hidden' : ''}`}
          >
            {photo}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 p-5 max-md:on-brand md:min-w-0 md:flex-1 md:flex-col md:flex-nowrap md:items-start md:justify-end md:gap-5 md:p-[clamp(1.5rem,3.4vw,3rem)]">
        <div className="min-w-0 flex-1 basis-40 md:flex-none md:basis-auto">
          <h2 className="heading text-[2.5rem] leading-[1.05] md:text-[clamp(2.25rem,5vw,4.25rem)]">
            {place.title}
          </h2>
          <p className="mt-2 text-[0.9375rem] md:mt-4 md:text-lg">
            {shelf ? range(shelf.total, shelf.from ?? 0) : <Bar like={range(10, usual)} />}
          </p>
        </div>
        <ButtonLink
          to="/bo-suu-tap/$handle"
          params={{ handle: place.slug }}
          className="max-md:bg-background max-md:text-ink"
        >
          {m.home_see_collection({ title: place.title })}
        </ButtonLink>
      </div>
    </section>
  )
}
