import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { PlusIcon } from '../../../../components/icons'
import { cn } from '../../../../lib/utils'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { ImageDropzone, MAX_IMAGES } from './image-dropzone'
import type { FormControl } from './variant-table'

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
  small = false,
}: {
  control: FormControl
  images: ReadonlyArray<ProductImage>
  indexes: ReadonlyArray<number>
  label: string
  onClick: () => void
  small?: boolean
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
        'shrink-0 overflow-hidden p-0 pointer-coarse:size-11',
        small ? 'size-8' : 'size-9',
        !imageId && 'border-dashed text-(--ui-muted-foreground)',
      )}
    >
      {imageId ? (
        <img src={imageUrl(imageId)} alt="" loading="lazy" className="size-full object-cover" />
      ) : imageId === undefined ? (
        <span className="text-xs">Khác</span>
      ) : (
        <PlusIcon />
      )}
    </Button>
  )
}

const tile =
  'h-auto w-full flex-col gap-1.5 p-1.5 whitespace-normal aria-pressed:border-(--ui-primary) aria-pressed:outline-2 aria-pressed:outline-(--ui-primary)'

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
  const [busy, setBusy] = useState(false)
  const pick = (imageId: string | null) => {
    onPick(imageId)
    onClose()
  }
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
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          <Button
            aria-pressed={current === null}
            disabled={busy}
            onClick={() => pick(null)}
            className={tile}
          >
            <span className="grid aspect-square w-full place-items-center rounded bg-(--ui-muted) p-2 text-xs font-normal text-(--ui-muted-foreground)">
              Dùng ảnh chính của sản phẩm
            </span>
            Không chọn
          </Button>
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
                className="aspect-square w-full rounded object-cover"
              />
              <span className="line-clamp-2 text-xs">{image.alt || `Ảnh ${index + 1}`}</span>
            </Button>
          ))}
        </div>
        <ImageDropzone
          room={MAX_IMAGES - images.length}
          disabled={busy}
          onImage={(image) => {
            onImage(image)
            pick(image.id)
          }}
          onUploading={(uploading) => {
            setBusy(uploading)
            onUploading(uploading)
          }}
        />
        <div className="flex justify-end">
          <DialogClose disabled={busy}>Đóng</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
