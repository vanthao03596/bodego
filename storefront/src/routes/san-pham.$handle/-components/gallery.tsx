import { useEffect, useRef, useState } from 'react'

import { ChangingPhoto, NoPhoto } from '../../../components/photo'
import { gently } from '../../../lib/motion'
import type { Product } from '../../../lib/shop'
import { m } from '../../../paraglide/messages'

interface GalleryProps {
  title: string
  /** Of the chosen color. One without an id is still on its way. */
  images: Product['images']
  /** Whether any color has more than one, which keeps the place for them all. */
  several: boolean
  /** Over the first photo. */
  note?: string | false
}

/** From the start of a photo to the start of the next. */
const step = (list: HTMLElement) => (list.firstElementChild?.clientWidth ?? list.clientWidth) + 8

/**
 * Phones swipe through the photos, and see a bit of the next one. Wider screens show them all, the
 * first one largest, and so is a last one that would be alone in its row. Another color changes the photos in their places, so that nothing jumps.
 */
export function Gallery({ title, images, several, note }: GalleryProps) {
  const strip = useRef<HTMLUListElement>(null)
  const [seen, setSeen] = useState(0)

  const show = (index: number, behavior: ScrollBehavior) => {
    const list = strip.current
    list?.scrollTo({ left: index * step(list), behavior })
  }
  // The photo of what was just chosen comes first.
  const main = images.at(0)?.id
  const shown = useRef(main)
  useEffect(() => {
    if (shown.current === main) return
    shown.current = main
    show(0, 'instant')
  }, [main])

  if (images.length === 0) {
    return (
      <div className="mx-2 aspect-square rounded-md bg-tile md:mx-0">
        <NoPhoto />
      </div>
    )
  }
  // One photo alone is wider, and as high as when there are several.
  const size =
    images.length > 1
      ? 'aspect-4/5 w-[calc(100%-1.75rem)] md:w-auto'
      : `w-full ${several ? 'h-[calc((100cqw-2.75rem)*1.25)] md:h-auto' : 'aspect-4/5'}`
  return (
    <div className="@container min-w-0">
      <ul
        ref={strip}
        aria-label={m.product_photos()}
        onScroll={(event) => {
          const list = event.currentTarget
          const last = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1
          setSeen(last ? images.length - 1 : Math.round(list.scrollLeft / step(list)))
        }}
        className="flex snap-x snap-mandatory scroll-px-2 [scrollbar-width:none] gap-2 overflow-x-auto overscroll-x-contain px-2 md:grid md:grid-cols-2 md:gap-3 md:overflow-visible md:px-0"
      >
        {images.map((image, index) => (
          <li
            // By place, so that the next color fades in over this one.
            key={index}
            // Until the first one is there, its copy from the card that led here, which the browser still has.
            style={
              index === 0 && image.id
                ? { backgroundImage: `url("/images/${image.id}?width=480")` }
                : undefined
            }
            className={`relative shrink-0 snap-start overflow-hidden rounded-md bg-tile bg-cover bg-center ${size} ${index === 0 || (index === images.length - 1 && index % 2 === 1) ? 'md:col-span-2 md:aspect-square' : ''}`}
          >
            {image.id && (
              <ChangingPhoto
                id={image.id}
                alt={image.alt || m.product_photo({ title, number: index + 1 })}
                size={index === 0 ? 'large' : 'half'}
                first={index === 0}
              />
            )}
            {index === 0 && note && (
              <p className="absolute inset-x-2 top-2 mx-auto w-fit rounded-sm bg-ink px-3 py-1 text-center text-sm text-white">
                {note}
              </p>
            )}
          </li>
        ))}
      </ul>
      {several && (
        <ul
          aria-label={m.product_thumbnails()}
          className="flex [scrollbar-width:none] gap-2 overflow-x-auto overscroll-x-contain px-4 pt-2.5 md:hidden"
        >
          {images.map((image, index) => (
            <li key={index} className="shrink-0">
              <button
                type="button"
                aria-label={m.product_show_photo({ number: index + 1 })}
                aria-current={index === seen}
                onClick={() => show(index, gently())}
                className="relative block h-18 w-15 pressable overflow-hidden rounded-sm border-2 border-transparent bg-tile [--pressed:0.95] aria-[current=true]:border-primary"
              >
                {image.id && <ChangingPhoto id={image.id} alt="" size="thumb" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
