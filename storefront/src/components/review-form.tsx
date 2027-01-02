import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from '@ui-sdk/react/drawer'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { Radio, RadioGroup } from '@ui-sdk/react/radio'
import { Rating, RatingItem } from '@ui-sdk/react/rating'
import { Textarea } from '@ui-sdk/react/textarea'
import { useId, useRef, useState } from 'react'

import { reviewLimits } from '../lib/shop'
import type { Fit, Order, OrderKey, Reviewable } from '../lib/shop'
import { shrinkPhoto } from '../lib/shrink'
import { m } from '../paraglide/messages'
import { addReviewPhoto, sendReview } from '../shop/orders.functions'
import { Button, iconLook } from './button'
import { CloseIcon, PlusIcon } from './icons'
import { Photo } from './photo'
import { Star } from './stars'
import { useSheetSide } from './use-sheet-side'

export interface DraftPhoto {
  key: string
  /** What the shop calls it. Not there while it's on its way. */
  id?: string
}

/** What a customer filled in so far. */
export interface Draft {
  /** 0: none yet. */
  rating: number
  fit: Fit
  body: string
  author: string
  photos: Array<DraftPhoto>
}

const words = [
  m.review_stars_1,
  m.review_stars_2,
  m.review_stars_3,
  m.review_stars_4,
  m.review_stars_5,
]
const fits = { tight: m.review_fit_tight, right: m.review_fit_right, loose: m.review_fit_loose }

interface ReviewFormProps {
  item: Reviewable
  by: OrderKey
  draft: Draft
  onChange: (change: (draft: Draft) => Partial<Draft>) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  finalFocus: () => HTMLElement | null | undefined
  /** The shop has it. The form stays busy until this is done. */
  onSent: (order: Order) => Promise<void>
}

export function ReviewForm({
  item,
  by,
  draft,
  onChange,
  open,
  onOpenChange,
  finalFocus,
  onSent,
}: ReviewFormProps) {
  const side = useSheetSide('right')
  const fitLabel = useId()
  const [problem, setProblem] = useState<string>()
  const { rating, fit, body, author, photos } = draft
  const set = (change: Partial<Draft>) => {
    setProblem(undefined)
    onChange(() => change)
  }
  const uploading = photos.some(({ id }) => !id)

  const send = async () => {
    setProblem(undefined)
    if (rating === 0) {
      setProblem(m.review_stars_missing())
      return
    }
    try {
      const result = await sendReview({
        data: {
          by,
          review: {
            productId: item.productId,
            rating,
            fit,
            body,
            author,
            photoIds: photos.flatMap(({ id }) => id ?? []),
          },
        },
      })
      if (result.ok) await onSent(result.value)
      else setProblem(result.message)
    } catch {
      setProblem(m.offline())
    }
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} side={side}>
      <DrawerBackdrop />
      <DrawerContent initialFocus="content" finalFocus={finalFocus} className="outline-none">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 md:px-6">
          <DrawerTitle className="heading text-xl">{m.review_form()}</DrawerTitle>
          <DrawerClose aria-label={m.review_close()} className={`${iconLook} -mr-2.5`}>
            <CloseIcon />
          </DrawerClose>
        </div>
        <form
          noValidate
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            if (!uploading) void send()
          }}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-5 md:px-6">
            <div className="flex items-center gap-3">
              <span className="block aspect-4/5 w-14 shrink-0 overflow-hidden rounded-sm bg-tile">
                <Photo id={item.imageId} alt="" size="thumb" />
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{item.title}</span>
                <span className="block text-sm text-muted-foreground">
                  {item.variants.join(', ')}
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3">
              <Rating
                aria-label={m.review_rate({ title: item.title })}
                value={rating || null}
                onValueChange={(next) => set({ rating: next ?? 0 })}
                getValueLabel={(value) => m.reviews_stars({ rating: value })}
                className="-ml-1.5 gap-0"
              >
                <RatingItem className="size-12 items-center justify-center before:hidden">
                  {({ fill }) => (
                    <Star
                      filled={fill === 1}
                      className={`visible! size-9! ${fill === 1 ? 'text-primary' : 'text-input'}`}
                    />
                  )}
                </RatingItem>
              </Rating>
              <span aria-live="polite">{rating > 0 && words[rating - 1]()}</span>
            </div>
            {item.askFit && (
              <div className="flex flex-col gap-2">
                <p id={fitLabel} className="font-medium">
                  {m.review_fit()}
                </p>
                <RadioGroup
                  aria-labelledby={fitLabel}
                  value={fit || null}
                  onValueChange={(next) => set({ fit: next as Fit })}
                  className="grid grid-cols-3 gap-2"
                >
                  {Object.entries(fits).map(([value, label]) => (
                    <Radio
                      key={value}
                      value={value}
                      className="h-auto min-h-control w-auto min-w-0 pressable rounded-md border-0 bg-tile px-2 py-2 text-base text-foreground hover:bg-border data-checked:bg-primary data-checked:text-primary-foreground"
                    >
                      {label()}
                    </Radio>
                  ))}
                </RadioGroup>
              </div>
            )}
            <Field>
              <FieldLabel>
                {m.review_body()}{' '}
                <span className="font-normal text-muted-foreground">{m.optional()}</span>
              </FieldLabel>
              <Textarea
                rows={4}
                maxLength={reviewLimits.body}
                placeholder={item.askFit ? m.review_body_hint_fit() : m.review_body_hint()}
                value={body}
                onChange={(event) => set({ body: event.target.value })}
              />
            </Field>
            <PhotoField
              by={by}
              photos={photos}
              onChange={(change) => onChange((now) => ({ photos: change(now.photos) }))}
            />
            <Field>
              <FieldLabel>
                {m.review_author()}{' '}
                <span className="font-normal text-muted-foreground">{m.optional()}</span>
              </FieldLabel>
              <Input
                maxLength={reviewLimits.author}
                autoComplete="off"
                placeholder={m.reviews_nameless()}
                value={author}
                onChange={(event) => set({ author: event.target.value })}
              />
            </Field>
          </div>
          <div className="flex flex-col gap-2.5 border-t border-border px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:px-6">
            {problem ? (
              <p role="alert" className="text-sm font-medium text-sale">
                {problem}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">{m.review_policy()}</p>
            )}
            <Button type="button" onClick={send} disabled={uploading}>
              {uploading ? m.review_uploading() : m.review_send()}
            </Button>
            {/* Lets Enter send the form: the button above keeps itself busy. */}
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </div>
        </form>
      </DrawerContent>
    </Drawer>
  )
}

interface PhotoFieldProps {
  by: OrderKey
  photos: Array<DraftPhoto>
  onChange: (change: (photos: Array<DraftPhoto>) => Array<DraftPhoto>) => void
}

/** The photos of a review. Each goes to the shop as soon as it's chosen, so that sending the review takes no time. */
function PhotoField({ by, photos, onChange }: PhotoFieldProps) {
  const label = useId()
  const add = useRef<HTMLButtonElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string>()
  const room = reviewLimits.photos - photos.length

  const upload = async (key: string, file: File) => {
    const drop = (why: string) => {
      setProblem(why)
      onChange((now) => now.filter((photo) => photo.key !== key))
    }
    const photo = await shrinkPhoto(file)
    if (!photo) {
      drop(m.review_photo_unreadable())
      return
    }
    const data = new FormData()
    data.set('by', JSON.stringify(by))
    data.set('photo', photo)
    try {
      const result = await addReviewPhoto({ data })
      if (!result.ok) drop(result.message)
      else {
        const { id } = result.value
        onChange((now) => now.map((one) => (one.key === key ? { key, id } : one)))
      }
    } catch {
      drop(m.review_photo_lost())
    }
  }
  const choose = async (chosen: Array<File>) => {
    setProblem(chosen.length > room ? m.review_photos_most() : undefined)
    const fresh = chosen.slice(0, room).map((file) => ({ key: crypto.randomUUID(), file }))
    onChange((now) => [...now, ...fresh.map(({ key }) => ({ key }))])
    // One after the other: several large photos at once are too much for a small phone.
    for (const { key, file } of fresh) await upload(key, file)
  }

  return (
    <div role="group" aria-labelledby={label} className="flex flex-col gap-2">
      <p id={label} className="font-medium">
        {m.review_photos()}{' '}
        <span className="font-normal text-muted-foreground">{m.review_photos_hint()}</span>
      </p>
      <ul className="flex flex-wrap gap-2">
        {photos.map(({ key, id }, index) => (
          <li key={key} className="relative size-20 overflow-hidden rounded-sm bg-tile">
            {id ? (
              <Photo id={id} alt={m.review_photo({ number: index + 1 })} size="thumb" />
            ) : (
              <span
                role="img"
                aria-label={m.review_uploading()}
                className="bar block size-full rounded-none"
              />
            )}
            {id && (
              <button
                type="button"
                aria-label={m.review_photo_remove({ number: index + 1 })}
                onClick={() => {
                  setProblem(undefined)
                  onChange((now) => now.filter((photo) => photo.key !== key))
                  add.current?.focus({ preventScroll: true })
                }}
                className="absolute top-0 right-0 flex size-11 pressable items-start justify-end p-1"
              >
                <span className="flex size-6 items-center justify-center rounded-full bg-ink text-white">
                  <CloseIcon width={14} height={14} strokeWidth={2.4} />
                </span>
              </button>
            )}
          </li>
        ))}
        <li className={room > 0 ? '' : 'hidden'}>
          <button
            ref={add}
            type="button"
            aria-label={m.review_photo_add()}
            onClick={() => files.current?.click()}
            className="flex size-20 pressable items-center justify-center rounded-sm border border-dashed border-input text-muted-foreground hover:bg-tile"
          >
            <PlusIcon />
          </button>
        </li>
      </ul>
      <input
        ref={files}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const chosen = [...(event.currentTarget.files ?? [])]
          // So that the same one can be chosen again.
          event.currentTarget.value = ''
          void choose(chosen)
        }}
      />
      <p role="alert" className="text-sm font-medium text-sale empty:hidden">
        {problem}
      </p>
    </div>
  )
}
