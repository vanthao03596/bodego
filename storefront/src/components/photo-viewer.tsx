import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'

import { imageOf } from '../lib/images'
import type { ReviewPhoto } from '../lib/shop'
import { m } from '../paraglide/messages'
import { iconLook } from './button'
import { BackIcon, CloseIcon } from './icons'
import { Photo } from './photo'

/** The photos of a review, small. One that is tapped opens large, and from there the others. */
export function ReviewPhotos({ photos, of }: { photos: Array<ReviewPhoto>; of: string }) {
  const [shown, setShown] = useState(0)
  const [open, setOpen] = useState(false)
  if (photos.length === 0) return null
  const { id, width, height } = photos[Math.min(shown, photos.length - 1)]
  const step = (by: number) => setShown((shown + by + photos.length) % photos.length)
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {photos.map((photo, index) => (
          <li key={photo.id}>
            <button
              type="button"
              aria-label={m.reviews_open_photo({ number: index + 1, name: of })}
              onClick={() => {
                setShown(index)
                setOpen(true)
              }}
              className="block size-20 pressable overflow-hidden rounded-sm bg-tile [--pressed:0.95]"
            >
              <Photo id={photo.id} alt="" size="thumb" />
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogBackdrop />
        <DialogContent
          initialFocus="content"
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') step(-1)
            if (event.key === 'ArrowRight') step(1)
          }}
          className="w-[min(44rem,calc(100%-2rem))] gap-3 p-3 outline-none"
        >
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="pl-1 text-base font-medium">
              {m.reviews_photo({ number: shown + 1, count: photos.length, name: of })}
            </DialogTitle>
            <DialogClose aria-label={m.reviews_close_photo()} className={iconLook}>
              <CloseIcon />
            </DialogClose>
          </div>
          <img
            key={id}
            {...imageOf(id, 'half')}
            alt={m.reviews_photo({ number: shown + 1, count: photos.length, name: of })}
            width={width ?? 800}
            height={height ?? 800}
            className="max-h-[calc(100dvh-12rem)] w-full rounded-sm bg-tile object-contain"
          />
          {photos.length > 1 && (
            <div className="flex justify-center gap-4">
              <button
                type="button"
                aria-label={m.reviews_photo_before()}
                onClick={() => step(-1)}
                className={iconLook}
              >
                <BackIcon />
              </button>
              <button
                type="button"
                aria-label={m.reviews_photo_after()}
                onClick={() => step(1)}
                className={iconLook}
              >
                <BackIcon className="rotate-180" />
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
