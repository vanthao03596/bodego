import { Link, linkOptions } from '@tanstack/react-router'
import {
  Carousel,
  CarouselContent,
  CarouselIndicator,
  CarouselIndicatorGroup,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselViewport,
} from '@ui-sdk/react/carousel'

import { imageOf } from '../lib/images'
import type { Banner } from '../lib/shop'
import { m } from '../paraglide/messages'
import { ButtonLink, iconLook } from './button'
import { ChevronIcon } from './icons'
import { NoPhoto } from './photo'

/** A bit wider than the rest of the page. */
export const panel = 'mx-auto w-[calc(100%-1rem)] max-w-[92rem] md:w-[calc(100%-2rem)]'

/** Which banner is shown, from 1. Without it, the banners keep that themselves. */
export interface Paging {
  page?: number
  onPageChange?: (page: number) => void
}
interface BannersProps extends Paging {
  banners: Array<Banner>
  /** At the top of the page, so the first photo shouldn't wait. */
  first: boolean
}

/**
 * A block of banners. Customers swipe or click through several: they never
 * move by themselves, so nobody loses what they are reading.
 */
export function Banners({ banners, first, ...paging }: BannersProps) {
  // As wide on phones too if there are only wide pictures, or else as high as a phone's.
  const wide = banners.every(({ layout, phoneImageId }) => layout === 'picture' && !phoneImageId)
  const frame = `h-full ${wide ? 'aspect-12/5' : 'min-h-[calc((100vw-1rem)*5/4)]'} md:aspect-auto md:min-h-[min(38.5rem,calc((100vw-2rem)*5/12))]`
  if (banners.length === 1) {
    return (
      <section aria-label={m.home_banners()} className={panel}>
        <Slide banner={banners[0]} frame={frame} first={first} />
      </section>
    )
  }
  const step = `${iconLook} max-md:hidden aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:opacity-30`
  return (
    <Carousel
      aria-label={m.home_banners()}
      aria-roledescription={m.home_banners_role()}
      className={`${panel} block`}
      {...paging}
    >
      <CarouselViewport className="rounded-lg">
        <CarouselContent className="gap-2">
          {banners.map((banner, index) => (
            <CarouselItem
              // The order only changes when the page loads again.
              key={index}
              aria-roledescription={m.home_banner_role()}
              aria-label={m.home_banner_place({ page: index + 1, count: banners.length })}
            >
              <Slide banner={banner} frame={frame} first={first && index === 0} />
            </CarouselItem>
          ))}
        </CarouselContent>
      </CarouselViewport>
      <div className="mt-2 -mb-3 flex items-center justify-center md:mt-1.5 md:-mb-7 md:gap-3">
        <CarouselPrevious aria-label={m.home_banner_previous()} className={step}>
          <ChevronIcon className="rotate-90" />
        </CarouselPrevious>
        <CarouselIndicatorGroup aria-label={m.home_banner_choose()} className="gap-0">
          {banners.map((banner, index) => (
            <CarouselIndicator
              key={index}
              page={index + 1}
              aria-label={banner.title}
              className="group flex size-8 items-center justify-center rounded-full border-0 bg-transparent after:hidden data-selected:bg-transparent"
            >
              <span className="size-2 rounded-full bg-input transition-[width,background-color] duration-200 ease-out group-data-selected:w-5 group-data-selected:bg-(--primary-text) motion-reduce:transition-none" />
            </CarouselIndicator>
          ))}
        </CarouselIndicatorGroup>
        <CarouselNext aria-label={m.home_banner_next()} className={step}>
          <ChevronIcon className="-rotate-90" />
        </CarouselNext>
      </div>
    </Carousel>
  )
}

function Slide({ banner, frame, first }: { banner: Banner; frame: string; first: boolean }) {
  const target = linkOf(banner)
  if (banner.layout === 'picture') {
    const look = `relative block overflow-hidden rounded-lg bg-tile ${frame}`
    const picture = <Picture banner={banner} alt={banner.title} first={first} />
    return target ? (
      <Link {...target} className={`${look} transition-opacity active:opacity-90`}>
        {picture}
      </Link>
    ) : (
      <div className={look}>{picture}</div>
    )
  }
  return (
    <div
      className={`flex flex-col overflow-hidden rounded-lg bg-hero md:flex-row-reverse ${frame}`}
    >
      <div className="relative min-h-[60vw] flex-1 bg-tile md:min-h-0 md:flex-none md:basis-3/5">
        <Picture banner={banner} alt="" first={first} />
      </div>
      <div className="flex flex-col items-start gap-3 p-5 max-md:on-brand md:min-w-0 md:flex-1 md:justify-end md:gap-5 md:p-[clamp(1.5rem,3.4vw,3rem)]">
        <h2 className="heading text-[2rem] leading-[1.05] md:text-[clamp(1.75rem,4vw,3.5rem)]">
          {banner.title}
        </h2>
        {banner.body && (
          <p className="text-[0.9375rem] whitespace-pre-line md:text-lg">{banner.body}</p>
        )}
        {target && (
          <ButtonLink {...target} className="mt-1 max-md:bg-background max-md:text-ink">
            {banner.button || m.home_banner_button()}
          </ButtonLink>
        )}
      </div>
    </div>
  )
}

function Picture({ banner, alt, first }: { banner: Banner; alt: string; first: boolean }) {
  const { layout, imageId, phoneImageId } = banner
  // Only while staff are making it.
  if (!imageId) {
    return (
      <span className="absolute inset-0">
        <NoPhoto />
      </span>
    )
  }
  // On a phone a wide picture with texts in it is shown whole: cutting it would cut them.
  const fit = layout === 'picture' && !phoneImageId ? 'max-md:object-contain' : ''
  const phone = phoneImageId && imageOf(phoneImageId, 'full')
  return (
    <picture>
      {phone && <source media="(max-width: 47.99rem)" srcSet={phone.srcSet} sizes={phone.sizes} />}
      <img
        {...imageOf(imageId, layout === 'picture' ? 'full' : 'large')}
        alt={alt}
        loading={first ? 'eager' : 'lazy'}
        fetchPriority={first ? 'high' : 'auto'}
        decoding="async"
        draggable={false}
        className={`absolute inset-0 size-full object-cover ${fit}`}
      />
    </picture>
  )
}

/** Nothing for one that leads nowhere, or to what isn't on sale anymore. */
export function linkOf({ link, slug }: Pick<Banner, 'link' | 'slug'>) {
  switch (link) {
    case 'all':
      return linkOptions({ to: '/san-pham' })
    case 'newest':
      return linkOptions({ to: '/san-pham', search: { sap: 'moi' } })
    case 'category':
      return linkOptions({ to: '/danh-muc/$slug', params: { slug } })
    case 'collection':
      return linkOptions({ to: '/bo-suu-tap/$handle', params: { handle: slug } })
    case 'product':
      return linkOptions({ to: '/san-pham/$handle', params: { handle: slug } })
    case 'page':
      return linkOptions({ to: '/trang/$handle', params: { handle: slug } })
    case 'none':
      return undefined
  }
}
