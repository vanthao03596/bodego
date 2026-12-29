import { useState } from 'react'

import { Button } from '../../../../components/button'
import { MoreIcon } from '../../../../components/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../../../components/menu'
import { Grip, GripArea, Sortable } from '../../../../components/sortable'
import { formatCount } from '../../../../lib/format'
import { cn } from '../../../../lib/utils'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { ImageDialog } from './image-dialog'
import { AddImage, aroundImages, ImageDropzone, MAX_IMAGES, UploadTile } from './image-dropzone'
import { useImageUploads } from './use-image-uploads'
import { t } from '../../../../lib/text'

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
  /** How many variants show this image. */
  usesOf: (id: string) => number
  /** Uploads run before the form is saved, which has to wait for them. */
  onUploading: (uploading: boolean) => void
  disabled: boolean
  error?: string
}

/** Always with its number: descriptions can be the same. */
const nameOf = (image: ProductImage, index: number) =>
  image.alt
    ? t('ảnh {number}, {alt}', { number: index + 1, alt: image.alt })
    : t('ảnh {number}', { number: index + 1 })

/** On top of a photo it needs a background of its own. For fingers it's larger, and below the photo. */
const onPhoto =
  'pointer-events-auto border-border bg-surface pointer-coarse:border-transparent pointer-coarse:bg-transparent'

/** A product's images, in order. The files are uploaded at once; the form only holds their IDs. */
export function ImageField({
  value,
  onValueChange,
  removed,
  onRemovedChange,
  usesOf,
  onUploading,
  disabled,
  error,
}: ImageFieldProps) {
  const [shown, setShown] = useState<string | null>(null)
  const { uploads, add, retry, dismiss } = useImageUploads({
    onImage: (image) => onValueChange((images) => [...images, image]),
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
  const uses = last ? usesOf(last.image.id) : 0

  return (
    <div className="grid gap-4">
      <ImageDropzone
        multiple
        room={room}
        disabled={disabled}
        onFiles={add}
        className={value.length + uploads.length > 0 ? aroundImages : undefined}
      >
        {value.length + uploads.length === 0 ? (
          <>
            <AddImage>{t('Thêm ảnh')}</AddImage>
            <span className="pointer-coarse:hidden">
              {t('hoặc thả nhiều ảnh cùng lúc vào đây')}
            </span>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4 lg:grid-cols-5 xl:grid-cols-6">
            {value.length > 0 && (
              <Sortable
                label={t('Thứ tự ảnh')}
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
                          aria-label={t('Xem {name}', { name })}
                          onClick={() => setShown(image.id)}
                          className={cn(
                            'aspect-square h-auto w-full overflow-hidden border-border bg-canvas p-0',
                            movable && 'cursor-grab',
                          )}
                        >
                          <img
                            src={imageUrl(image.id)}
                            alt=""
                            draggable={false}
                            className="size-full object-contain"
                          />
                        </Button>
                        {index === 0 && (
                          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-sm bg-caption px-1.5 py-0.5 text-xs font-medium text-caption-foreground">
                            {t('Chính')}
                          </span>
                        )}
                      </GripArea>
                      <div className="pointer-events-none absolute inset-x-1 top-1 flex justify-between pointer-coarse:static">
                        {movable && <Grip label={t('Kéo {name}', { name })} className={onPhoto} />}
                        <Menu>
                          <MenuTrigger
                            variant="ghost"
                            size="sm"
                            aria-label={t('Thao tác với {name}', { name })}
                            className={cn(onPhoto, 'ml-auto')}
                          >
                            <MoreIcon />
                          </MenuTrigger>
                          <MenuContent className="pointer-events-auto">
                            <MenuItem value="show" onSelect={() => setShown(image.id)}>
                              {t('Xem và mô tả')}
                            </MenuItem>
                            {index > 0 && (
                              <>
                                <MenuItem value="main" onSelect={() => moveTo(image.id, 0)}>
                                  {t('Đặt làm ảnh chính')}
                                </MenuItem>
                                <MenuItem value="back" onSelect={() => moveTo(image.id, index - 1)}>
                                  {t('Đưa lên trước')}
                                </MenuItem>
                              </>
                            )}
                            {index < value.length - 1 && (
                              <MenuItem value="on" onSelect={() => moveTo(image.id, index + 1)}>
                                {t('Đưa ra sau')}
                              </MenuItem>
                            )}
                            <MenuSeparator />
                            <MenuItem value="remove" onSelect={() => remove(index)}>
                              {t('Bỏ ảnh')}
                            </MenuItem>
                          </MenuContent>
                        </Menu>
                      </div>
                      <span
                        className="truncate text-xs text-muted-foreground pointer-coarse:hidden"
                        title={image.alt || undefined}
                      >
                        {image.alt || t('Chưa có mô tả')}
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
                {room > 0 ? t('Thêm ảnh') : t('Đủ {max} ảnh', { max: MAX_IMAGES })}
              </AddImage>
            </div>
          </div>
        )}
      </ImageDropzone>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      {/* Stays in view above the save button while a long grid is on screen. */}
      <div role="status" className="sticky bottom-20 empty:hidden">
        {last && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm">
            <p className="min-w-0 break-words">
              {t('Đã bỏ {name}.', {
                name:
                  removed.length > 1
                    ? t('{count} ảnh', { count: removed.length })
                    : nameOf(last.image, last.index),
              })}
              {uses > 0 &&
                ` ${t('{count} biến thể đang dùng ảnh vừa bỏ sẽ theo ảnh chính.', { count: formatCount(uses) })}`}
            </p>
            <Button
              className="shrink-0"
              disabled={disabled || room <= 0}
              onClick={() => {
                onRemovedChange(removed.slice(0, -1))
                onValueChange((images) => images.toSpliced(last.index, 0, last.image))
              }}
            >
              {t('Hoàn tác')}
            </Button>
          </div>
        )}
      </div>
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
