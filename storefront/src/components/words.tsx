import { imageOf } from '../lib/images'
import type { Block } from '../lib/shop'
import { m } from '../paraglide/messages'
import { linkOf } from './banners'
import { ButtonLink } from './button'
import { NoPhoto } from './photo'

/** An image with texts beside it, or below it on a phone. */
export function PictureWords({ block, first }: { block: Block; first: boolean }) {
  const { image, side, title, body } = block
  return (
    <section className="shell grid grid-cols-1 items-center gap-5 md:grid-cols-2 md:gap-[clamp(2rem,6vw,6rem)]">
      <div
        className={`@container overflow-hidden rounded-lg bg-tile ${side === 'right' ? 'md:order-last' : ''}`}
      >
        {image ? (
          <img
            {...imageOf(image.id, 'half')}
            alt=""
            width={image.width ?? undefined}
            height={image.height ?? undefined}
            loading={first ? 'eager' : 'lazy'}
            fetchPriority={first ? 'high' : 'auto'}
            decoding="async"
            // Whole, unless it's narrower than the photos of products, which are 4:5.
            className="h-auto max-h-[125cqw] w-full object-cover"
          />
        ) : (
          <div className="aspect-4/3">
            <NoPhoto />
          </div>
        )}
      </div>
      <div className="flex flex-col items-start gap-3 md:gap-5">
        {title && (
          <h2 className="heading text-[1.75rem] md:text-[clamp(2rem,3.4vw,3rem)]">{title}</h2>
        )}
        {body && <p className="max-w-[34rem] whitespace-pre-line md:text-lg">{body}</p>}
        <Action block={block} look="outline" />
      </div>
    </section>
  )
}

export function Words({ block }: { block: Block }) {
  const { title, body } = block
  return (
    <section className="shell flex flex-col items-center gap-3 py-2 text-center md:gap-4 md:py-4">
      {title && (
        <h2 className="heading max-w-[60rem] text-[1.75rem] text-balance md:text-[2.5rem]">
          {title}
        </h2>
      )}
      {body && <p className="max-w-[40rem] whitespace-pre-line md:text-lg">{body}</p>}
      <Action block={block} />
    </section>
  )
}

/** The button of a block, if it leads anywhere. */
export function Action({ block, look }: { block: Block; look?: 'outline' | 'light' }) {
  const target = linkOf(block)
  return (
    target && (
      <ButtonLink look={look} {...target} className="mt-1">
        {block.button || m.home_banner_button()}
      </ButtonLink>
    )
  )
}
