import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { PlusIcon } from '../../../../components/icons'
import { cn } from '../../../../lib/utils'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { AddImage, aroundImages, ImageDropzone, MAX_IMAGES, UploadTile } from './image-dropzone'
import { useImageUploads } from './use-image-uploads'
import type { FormControl } from './variant-table'
import { m } from '../../../../lib/text'

/** The image that these variants share, null for none and undefined when they differ. */
export function sharedImage(
  images: ReadonlyArray<ProductImage>,
  imageIds: ReadonlyArray<string | null>,
) {
  // One that was taken out of the product is gone here too.
  const [first = null, ...others] = imageIds.map((id) =>
    images.some((image) => image.id === id) ? id : null,
  )
  return others.every((id) => id === first) ? first : undefined
}

/** Shows the image of one variant or a group, and opens the choice of another. */
export function VariantImageButton({
  control,
  images,
  indexes,
  label,
  onClick,
}: {
  control: FormControl
  images: ReadonlyArray<ProductImage>
  indexes: ReadonlyArray<number>
  label: string
  onClick: () => void
}) {
  const imageIds = useWatch({
    control,
    name: indexes.map((index) => `variants.${index}.imageId` as const),
  })
  const imageId = sharedImage(images, imageIds)
  return (
    <Button
      aria-label={label}
      onClick={onClick}
      className={cn(
        'flex size-control shrink-0 overflow-hidden p-0',
        !imageId && 'border-dashed text-muted-foreground',
      )}
    >
      {imageId ? (
        <img src={imageUrl(imageId)} alt="" loading="lazy" className="size-full object-cover" />
      ) : imageId === undefined ? (
        <span className="text-xs">{m.products_mixed()}</span>
      ) : (
        <PlusIcon />
      )}
    </Button>
  )
}

const tile =
  'h-auto w-full flex-col gap-1.5 p-1.5 whitespace-normal aria-pressed:border-primary aria-pressed:outline-2 aria-pressed:outline-primary'

/** Chooses one of the product's images, or adds one. A press on it is enough. */
export function VariantImageDialog({
  title,
  images,
  current,
  onPick,
  onImage,
  onUploading,
  onClose,
}: {
  title: string
  images: ReadonlyArray<ProductImage>
  /** Undefined when the variants have different ones. */
  current: string | null | undefined
  onPick: (imageId: string | null) => void
  onImage: (image: ProductImage) => void
  onUploading: (uploading: boolean) => void
  onClose: () => void
}) {
  const pick = (imageId: string | null) => {
    onPick(imageId)
    onClose()
  }
  const { uploads, busy, add, retry, dismiss } = useImageUploads({
    onImage: (image) => {
      onImage(image)
      pick(image.id)
    },
    onUploading,
  })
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
        <ImageDropzone
          room={MAX_IMAGES - images.length}
          disabled={busy}
          onFiles={add}
          className={aroundImages}
        >
          <div className="grid grid-cols-3 items-start gap-3 sm:grid-cols-4">
            <Button
              aria-pressed={current === null}
              disabled={busy}
              onClick={() => pick(null)}
              className={tile}
            >
              <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-sm bg-muted">
                {images.length > 0 && (
                  <img
                    src={imageUrl(images[0].id)}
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
            {!busy && (
              <AddImage tile>
                {images.length < MAX_IMAGES
                  ? m.products_upload_new_image()
                  : m.products_all_images_used({ max: MAX_IMAGES })}
              </AddImage>
            )}
            {images.map((image, index) => (
              <Button
                key={image.id}
                aria-pressed={current === image.id}
                disabled={busy}
                onClick={() => pick(image.id)}
                className={tile}
              >
                <img
                  src={imageUrl(image.id)}
                  alt=""
                  className="aspect-square w-full rounded-sm object-cover"
                />
                <span className="line-clamp-2 text-xs">
                  {image.alt || m.products_image_number({ number: index + 1 })}
                </span>
              </Button>
            ))}
          </div>
        </ImageDropzone>
        <div className="flex justify-end">
          <DialogClose disabled={busy}>{m.close()}</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
