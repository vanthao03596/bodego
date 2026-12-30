import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { PlusIcon } from '../../../../components/icons'
import { cn } from '../../../../lib/utils'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { MediaPicker } from '../../../../features/media/picker'
import {
  AddImage,
  aroundImages,
  FromLibrary,
  ImageDropzone,
  MAX_IMAGES,
  UploadTile,
} from './image-dropzone'
import { useImageUploads } from './use-image-uploads'
import type { FormControl } from './variant-table'
import { m } from '../../../../lib/text'

/** The images that these variants share, in order, and undefined when they differ. */
export function sharedImages(
  images: ReadonlyArray<ProductImage>,
  lists: ReadonlyArray<ReadonlyArray<string>>,
) {
  // One that was taken out of the product is gone here too.
  const known = new Set(images.map(({ id }) => id))
  const [first = [], ...others] = lists.map((ids) => ids.filter((id) => known.has(id)))
  return others.every((ids) => ids.join() === first.join()) ? first : undefined
}

interface OfVariants {
  control: FormControl
  images: ReadonlyArray<ProductImage>
  indexes: ReadonlyArray<number>
}

const useSharedImages = ({ control, images, indexes }: OfVariants) =>
  sharedImages(
    images,
    useWatch({ control, name: indexes.map((index) => `variants.${index}.imageIds` as const) }),
  )

/** Shows the image of one variant or a group, and opens the choice of others. */
export function VariantImageButton({
  label,
  onClick,
  ...variants
}: OfVariants & { label: string; onClick: () => void }) {
  const chosen = useSharedImages(variants)
  const count = chosen?.length ?? 0
  return (
    <Button
      aria-label={count > 1 ? `${label}, ${m.products_count_images({ count })}` : label}
      onClick={onClick}
      className={cn(
        'relative flex size-control shrink-0 overflow-hidden p-0',
        count === 0 && 'border-dashed text-muted-foreground',
      )}
    >
      {chosen === undefined ? (
        <span className="text-xs">{m.products_mixed()}</span>
      ) : count === 0 ? (
        <PlusIcon />
      ) : (
        <img
          src={`${imageUrl(chosen[0])}?size=thumb`}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      )}
      {count > 1 && (
        <span className="absolute right-0 bottom-0 rounded-tl-sm bg-caption px-1 text-xs leading-4 text-caption-foreground tabular-nums">
          {count}
        </span>
      )}
    </Button>
  )
}

const tile =
  'h-auto w-full flex-col gap-1.5 p-1.5 whitespace-normal aria-pressed:border-primary aria-pressed:outline-2 aria-pressed:outline-primary'

/** Chooses from the product's images, or adds some. They are the variant's in the order of the presses. */
export function VariantImageDialog({
  title,
  onPick,
  onImage,
  onUploading,
  onClose,
  ...variants
}: OfVariants & {
  title: string
  onPick: (change: (imageIds: ReadonlyArray<string>) => Array<string>) => void
  onImage: (image: ProductImage) => void
  onUploading: (uploading: boolean) => void
  onClose: () => void
}) {
  const { images } = variants
  const chosen = useSharedImages(variants)
  const [picking, setPicking] = useState(false)
  /** For the product too, which may have had them already. */
  const take = (added: ReadonlyArray<ProductImage>) => {
    added.forEach(onImage)
    onPick((ids) => [...new Set([...ids, ...added.map(({ id }) => id)])])
  }
  const { uploads, busy, add, retry, dismiss } = useImageUploads({
    onImage: (image) => take([image]),
    onUploading,
  })
  const room = MAX_IMAGES - images.length - uploads.length
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!busy) onClose()
      }}
    >
      <DialogBackdrop />
      {/* Outside the product's form, whose buttons and fields it would join. */}
      <DialogContent container={document.body} className="max-w-xl sm:w-full">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{m.products_choose_several_images()}</DialogDescription>
        <ImageDropzone room={room} disabled={false} onFiles={add} className={aroundImages}>
          <div className="grid grid-cols-3 items-start gap-3 sm:grid-cols-4">
            <Button
              aria-pressed={chosen?.length === 0}
              onClick={() => onPick(() => [])}
              className={tile}
            >
              <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-sm bg-muted">
                {images.length > 0 && (
                  <img
                    src={`${imageUrl(images[0].id)}?size=preview`}
                    alt=""
                    className="size-full object-cover opacity-40"
                  />
                )}
              </span>
              <span className="text-xs">{m.products_same_as_main_image()}</span>
            </Button>
            {/* Before the images, where a phone shows it without scrolling. */}
            {uploads.map((upload) => (
              <UploadTile
                key={upload.key}
                upload={upload}
                onRetry={() => retry(upload)}
                onDismiss={() => dismiss(upload.key)}
              />
            ))}
            <AddImage tile>
              {room > 0
                ? m.products_upload_new_image()
                : m.products_all_images_used({ max: MAX_IMAGES })}
            </AddImage>
            {room > 0 && <FromLibrary tile disabled={false} onClick={() => setPicking(true)} />}
            {images.map(({ id, alt }, index) => {
              const place = (chosen?.indexOf(id) ?? -1) + 1
              return (
                <Button
                  key={id}
                  aria-pressed={place > 0}
                  aria-description={place > 0 ? m.products_image_place({ place }) : undefined}
                  onClick={() =>
                    onPick((ids) =>
                      ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id],
                    )
                  }
                  className={cn(tile, 'relative')}
                >
                  <img
                    src={`${imageUrl(id)}?size=preview`}
                    alt=""
                    className="aspect-square w-full rounded-sm object-cover"
                  />
                  {place > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 left-2.5 grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground tabular-nums"
                    >
                      {place}
                    </span>
                  )}
                  <span className="line-clamp-2 text-xs">
                    {alt || m.products_image_number({ number: index + 1 })}
                  </span>
                </Button>
              )
            })}
          </div>
        </ImageDropzone>
        <div className="flex justify-end">
          <DialogClose data-variant="solid" disabled={busy}>
            {m.products_done()}
          </DialogClose>
        </div>
        {picking && (
          <MediaPicker
            title={title}
            max={room}
            onPick={(ids) => take(ids.map((id) => ({ id, alt: '' })))}
            onClose={() => setPicking(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
