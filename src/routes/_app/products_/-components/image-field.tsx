import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ErrorText } from '../../../../components/form-fields'
import { MoreIcon } from '../../../../components/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../../../components/menu'
import { Grip, GripArea, Sortable } from '../../../../components/sortable'
import { toast } from '../../../../components/toaster'
import { counted } from '../../../../lib/format'
import { cn } from '../../../../lib/utils'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { MediaPicker } from '../../../../features/media/picker'
import { ImageDialog } from './image-dialog'
import {
  AddImage,
  aroundImages,
  FromLibrary,
  ImageDropzone,
  MAX_IMAGES,
  UploadTile,
} from './image-dropzone'
import { useImageUploads } from './use-image-uploads'
import { m } from '../../../../lib/text'

/** An image that was taken out since the last save, and where it was. */
export interface RemovedImage {
  image: ProductImage
  index: number
}

interface ImageFieldProps {
  value: Array<ProductImage>
  onValueChange: (change: (value: Array<ProductImage>) => Array<ProductImage>) => void
  removed: ReadonlyArray<RemovedImage>
  onRemovedChange: (removed: ReadonlyArray<RemovedImage>) => void
  /** How many variants had this image, and have none now. */
  lostBy: (id: string) => number
  /** Uploads run before the form is saved, which has to wait for them. */
  onUploading: (uploading: boolean) => void
  disabled: boolean
  error?: string
}

/** Always with its number: descriptions can be the same. */
const nameOf = (image: ProductImage, index: number) =>
  image.alt
    ? m.products_image_number_alt({ number: index + 1, alt: image.alt })
    : m.products_image_number_inline({ number: index + 1 })

/** A product has each image once. */
export const withImages = (
  images: ReadonlyArray<ProductImage>,
  added: ReadonlyArray<ProductImage>,
) => [...images, ...added.filter(({ id }) => !images.some((image) => image.id === id))]

/** On top of a photo it needs a background of its own. For fingers it's larger, and below the photo. */
const onPhoto =
  'pointer-events-auto border-border bg-surface pointer-coarse:border-transparent pointer-coarse:bg-transparent'

/** A product's images, in order. The files are uploaded at once; the form only holds their IDs. */
export function ImageField({
  value,
  onValueChange,
  removed,
  onRemovedChange,
  lostBy,
  onUploading,
  disabled,
  error,
}: ImageFieldProps) {
  const [shown, setShown] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const { uploads, add, retry, dismiss } = useImageUploads({
    // The library can have had it already, and so can the product.
    onImage: (image) => onValueChange((images) => withImages(images, [image])),
    onUploading,
  })
  const room = MAX_IMAGES - value.length - uploads.length
  const shownIndex = value.findIndex(({ id }) => id === shown)
  const movable = !disabled && value.length > 1

  const moveTo = (id: string, to: number) =>
    onValueChange((images) => {
      const image = images.find((other) => other.id === id)
      return image ? images.filter((other) => other !== image).toSpliced(to, 0, image) : images
    })
  const remove = (index: number) => {
    const image = value[index]
    onRemovedChange([...removed, { image, index }])
    onValueChange((images) => images.filter(({ id }) => id !== image.id))
  }
  const last = removed.at(-1)
  const without = last ? lostBy(last.image.id) : 0

  return (
    <div className="grid gap-4">
      <ImageDropzone
        room={room}
        disabled={disabled}
        onFiles={add}
        className={value.length + uploads.length > 0 ? aroundImages : undefined}
      >
        {value.length + uploads.length === 0 ? (
          <>
            <div className="flex flex-wrap justify-center gap-2">
              <AddImage>{m.products_add_images()}</AddImage>
              <FromLibrary disabled={disabled} onClick={() => setPicking(true)} />
            </div>
            <span className="pointer-coarse:hidden">
              {m.products_or_drop_several_images_here()}
            </span>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4 lg:grid-cols-5 xl:grid-cols-6">
            {value.length > 0 && (
              <Sortable
                label={m.products_order_of_images()}
                grid
                items={value}
                itemKey={({ id }) => id}
                itemLabel={(image) => nameOf(image, value.indexOf(image))}
                onReorder={(images) =>
                  // An upload that finished during the drag stays, at the end.
                  onValueChange((now) => [
                    ...images,
                    ...now.filter(({ id }) => !images.some((image) => image.id === id)),
                  ])
                }
                disabled={!movable}
                className="contents"
                itemClassName="group relative grid min-w-0 content-start gap-1"
              >
                {(image, index) => {
                  const name = nameOf(image, index)
                  return (
                    <>
                      <GripArea className="relative">
                        <Button
                          aria-label={m.products_view_name({ name })}
                          onClick={() => setShown(image.id)}
                          className={cn(
                            'aspect-square h-auto w-full overflow-hidden border-border bg-canvas p-0',
                            movable && 'cursor-grab',
                          )}
                        >
                          <img
                            src={`${imageUrl(image.id)}?size=preview`}
                            alt=""
                            draggable={false}
                            className="size-full object-contain"
                          />
                        </Button>
                        {index === 0 && (
                          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-sm bg-caption px-1.5 py-0.5 text-xs font-medium text-caption-foreground">
                            {m.main()}
                          </span>
                        )}
                      </GripArea>
                      <div className="pointer-events-none absolute inset-x-1 top-1 flex justify-between pointer-coarse:static">
                        {movable && <Grip label={m.drag_name({ name })} className={onPhoto} />}
                        <Menu>
                          <MenuTrigger
                            variant="ghost"
                            size="sm"
                            aria-label={m.actions_for({ name })}
                            className={cn(onPhoto, 'ml-auto')}
                          >
                            <MoreIcon />
                          </MenuTrigger>
                          <MenuContent className="pointer-events-auto">
                            <MenuItem value="show" onSelect={() => setShown(image.id)}>
                              {m.products_view_and_describe()}
                            </MenuItem>
                            {index > 0 && (
                              <>
                                <MenuItem value="main" onSelect={() => moveTo(image.id, 0)}>
                                  {m.products_make_it_main_image()}
                                </MenuItem>
                                <MenuItem value="back" onSelect={() => moveTo(image.id, index - 1)}>
                                  {m.products_move_earlier()}
                                </MenuItem>
                              </>
                            )}
                            {index < value.length - 1 && (
                              <MenuItem value="on" onSelect={() => moveTo(image.id, index + 1)}>
                                {m.products_move_later()}
                              </MenuItem>
                            )}
                            <MenuSeparator />
                            <MenuItem value="remove" onSelect={() => remove(index)}>
                              {m.products_remove_image()}
                            </MenuItem>
                          </MenuContent>
                        </Menu>
                      </div>
                      <span
                        className="truncate text-xs text-muted-foreground pointer-coarse:hidden"
                        title={image.alt || undefined}
                      >
                        {image.alt || m.products_no_description_yet()}
                      </span>
                    </>
                  )
                }}
              </Sortable>
            )}
            {uploads.map((upload) => (
              <UploadTile
                key={upload.key}
                upload={upload}
                onRetry={() => retry(upload)}
                onDismiss={() => dismiss(upload.key)}
              />
            ))}
            <div>
              <AddImage tile>
                {room > 0
                  ? m.products_add_images()
                  : m.products_all_images_used({ max: MAX_IMAGES })}
              </AddImage>
            </div>
            {room > 0 && (
              <div>
                <FromLibrary tile disabled={disabled} onClick={() => setPicking(true)} />
              </div>
            )}
          </div>
        )}
      </ImageDropzone>
      <ErrorText>{error}</ErrorText>
      {/* Stays in view above the save button while a long grid is on screen. */}
      <div role="status" className="sticky bottom-20 empty:hidden">
        {last && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm">
            <p className="min-w-0 break-words">
              {m.products_removed_name({
                name:
                  removed.length > 1
                    ? m.products_count_images({ count: removed.length })
                    : nameOf(last.image, last.index),
              })}
              {without > 0 &&
                ` ${m.products_variants_with_this_image_will({ count: counted(without) })}`}
            </p>
            <Button
              className="shrink-0"
              disabled={disabled || room <= 0}
              onClick={() => {
                onRemovedChange(removed.slice(0, -1))
                onValueChange((images) => images.toSpliced(last.index, 0, last.image))
              }}
            >
              {m.undo()}
            </Button>
          </div>
        )}
      </div>
      {picking && (
        <MediaPicker
          title={m.media_choose_for_product()}
          max={room}
          onPick={(ids) => {
            const added = withImages(
              value,
              ids.map((id) => ({ id, alt: '' })),
            )
            const twice = value.length + ids.length - added.length
            if (twice > 0) toast.error(m.media_some_there_already({ count: counted(twice) }))
            onValueChange((images) => withImages(images, added.slice(value.length)))
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {shownIndex >= 0 && (
        <ImageDialog
          images={value}
          index={shownIndex}
          onShow={setShown}
          onDescribe={(alt) =>
            onValueChange((images) =>
              images.map((image) => (image.id === shown ? { ...image, alt } : image)),
            )
          }
          onMakeMain={() => moveTo(value[shownIndex].id, 0)}
          onRemove={() => {
            remove(shownIndex)
            setShown(null)
          }}
          onClose={() => setShown(null)}
        />
      )}
    </div>
  )
}
