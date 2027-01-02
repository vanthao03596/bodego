import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from '../../../../components/icons'
import { buttonLook } from '../../../../components/styles'
import { imageUrl } from '../../../../features/products/model'
import { authorOf } from '../../../../features/reviews/model'
import type { Review } from '../../../../features/reviews/model'
import { m } from '../../../../lib/text'

/** The customer's photos, small. One that is pressed opens large, and from there the others. */
export function ReviewPhotos({ review }: { review: Review }) {
  const { photos } = review
  const [shown, setShown] = useState(0)
  const [open, setOpen] = useState(false)
  if (photos.length === 0) return null
  const index = Math.min(shown, photos.length - 1)
  const name = authorOf(review)
  const title = m.reviews_photo({ number: index + 1, count: photos.length, name })
  const step = (by: number) => setShown((index + by + photos.length) % photos.length)
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {photos.map(({ id }, at) => (
          <li key={id}>
            <button
              type="button"
              aria-label={m.reviews_open_photo({ number: at + 1, name })}
              className="block size-16 overflow-hidden rounded-md border border-border bg-muted hover:opacity-85"
              onClick={() => {
                setShown(at)
                setOpen(true)
              }}
            >
              <img
                src={`${imageUrl(id)}?size=thumb`}
                alt=""
                loading="lazy"
                className="size-full object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogBackdrop />
        <DialogContent
          initialFocus="content"
          onKeyDown={(event) => {
            if (photos.length < 2) return
            if (event.key === 'ArrowLeft') step(-1)
            if (event.key === 'ArrowRight') step(1)
          }}
          className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 outline-none"
        >
          <header className="flex items-center gap-2 border-b border-border py-2 pr-2 pl-5">
            <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
            {photos.length > 1 && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={m.media_previous()}
                  onClick={() => step(-1)}
                >
                  <ChevronLeftIcon />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={m.media_next()}
                  onClick={() => step(1)}
                >
                  <ChevronRightIcon />
                </Button>
              </>
            )}
            <DialogClose aria-label={m.close()} {...buttonLook({ variant: 'ghost', size: 'sm' })}>
              <CloseIcon />
            </DialogClose>
          </header>
          <img
            key={photos[index].id}
            src={imageUrl(photos[index].id)}
            alt={title}
            className="h-[70dvh] min-h-0 w-full bg-muted object-contain"
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
