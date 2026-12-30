import { useEffect, useRef, useState } from 'react'

import { Photo } from '../../../components/photo'
import type { Product } from '../../../lib/shop'
import { m } from '../../../paraglide/messages'

interface GalleryProps {
  title: string
  images: Product['images']
  /** The photo of the chosen color. */
  active: string | null
}

/** From the start of a photo to the start of the next. */
const step = (list: HTMLElement) => (list.firstElementChild?.clientWidth ?? list.clientWidth) + 8

/** Phones swipe through the photos, and see a bit of the next one. Wider screens show them all, the active one first and largest. */
export function Gallery({ title, images, active }: GalleryProps) {
  const strip = useRef<HTMLUListElement>(null)
  const [seen, setSeen] = useState(active ?? images.at(0)?.id)
  const main = active ?? images.at(0)?.id

  const show = (id: string, behavior: ScrollBehavior) => {
    const list = strip.current
    const index = images.findIndex((image) => image.id === id)
    if (list && index >= 0) list.scrollTo({ left: index * step(list), behavior })
  }
  // Without this, choosing a color on a phone would leave the photo of the old one.
  const shown = useRef(images.at(0)?.id)
  useEffect(() => {
    if (!active || shown.current === active) return
    shown.current = active
    show(active, 'instant')
  })

  if (images.length === 0) return <div className="mx-2 aspect-square rounded-md bg-tile md:mx-0" />
  return (
    <div className="min-w-0">
      <ul
        ref={strip}
        aria-label={m.product_photos()}
        onScroll={(event) => {
          const list = event.currentTarget
          const last = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1
          setSeen(images.at(last ? -1 : Math.round(list.scrollLeft / step(list)))?.id)
        }}
        className="flex snap-x snap-mandatory scroll-px-2 [scrollbar-width:none] gap-2 overflow-x-auto px-2 md:grid md:grid-cols-2 md:gap-3 md:overflow-visible md:px-0"
      >
        {images.map((image, index) => (
          <li
            key={image.id}
            className={`aspect-4/5 shrink-0 snap-start overflow-hidden rounded-md bg-tile ${
              images.length > 1 ? 'w-[calc(100%-1.75rem)] md:w-auto' : 'w-full'
            } ${image.id === main ? 'md:order-first md:col-span-2 md:aspect-square' : ''}`}
          >
            <Photo
              id={image.id}
              alt={image.alt || m.product_photo({ title, number: index + 1 })}
              first={image.id === main}
            />
          </li>
        ))}
      </ul>
      {images.length > 1 && (
        <ul
          aria-label={m.product_thumbnails()}
          className="flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pt-2.5 md:hidden"
        >
          {images.map((image, index) => (
            <li key={image.id} className="shrink-0">
              <button
                type="button"
                aria-label={m.product_show_photo({ number: index + 1 })}
                aria-current={image.id === seen}
                onClick={() => show(image.id, 'smooth')}
                className="block h-18 w-15 overflow-hidden rounded-sm border-2 border-transparent bg-tile aria-[current=true]:border-primary"
              >
                <Photo id={image.id} alt="" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
