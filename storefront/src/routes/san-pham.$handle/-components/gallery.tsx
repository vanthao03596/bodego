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

/** Phones swipe through the photos. Wider screens show them all, the active one first and largest. */
export function Gallery({ title, images, active }: GalleryProps) {
  const strip = useRef<HTMLUListElement>(null)
  const [seen, setSeen] = useState(active ?? images.at(0)?.id)
  const main = active ?? images.at(0)?.id

  const show = (id: string, behavior: ScrollBehavior) => {
    const list = strip.current
    const index = images.findIndex((image) => image.id === id)
    if (list && index >= 0) list.scrollTo({ left: index * list.clientWidth, behavior })
  }
  // Without this, choosing a color on a phone would leave the photo of the old one.
  const shown = useRef(images.at(0)?.id)
  useEffect(() => {
    if (!active || shown.current === active) return
    shown.current = active
    show(active, 'instant')
  })

  if (images.length === 0) return <div className="aspect-square bg-tile md:rounded-md" />
  return (
    <div className="min-w-0">
      <ul
        ref={strip}
        aria-label={m.product_photos()}
        onScroll={(event) => {
          const list = event.currentTarget
          setSeen(images[Math.round(list.scrollLeft / list.clientWidth)]?.id)
        }}
        className="flex snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto md:grid md:grid-cols-2 md:gap-3 md:overflow-visible"
      >
        {images.map((image, index) => (
          <li
            key={image.id}
            className={`aspect-[10/11] w-full shrink-0 snap-start overflow-hidden bg-tile md:rounded-md ${
              image.id === main
                ? 'md:order-first md:col-span-2 md:aspect-square'
                : 'md:aspect-[5/6]'
            }`}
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
                className="block h-18 w-15 overflow-hidden rounded-sm border-2 border-transparent bg-tile aria-[current=true]:border-ink"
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
