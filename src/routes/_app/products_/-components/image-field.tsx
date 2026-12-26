import { Input } from '@ui-sdk/react/input'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { ArrowLeftIcon, CloseIcon } from '../../../../components/icons'
import { Grip, GripArea, Sortable } from '../../../../components/sortable'
import { cn } from '../../../../lib/utils'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { ImageDropzone, MAX_IMAGES } from './image-dropzone'

interface ImageFieldProps {
  value: Array<ProductImage>
  onValueChange: (change: (value: Array<ProductImage>) => Array<ProductImage>) => void
  /** Uploads run before the form is saved, which has to wait for them. */
  onUploading: (uploading: boolean) => void
  disabled: boolean
  error?: string
}

/** A product's images, in order. The files are uploaded at once; the form only holds their IDs. */
export function ImageField({
  value,
  onValueChange,
  onUploading,
  disabled,
  error,
}: ImageFieldProps) {
  const [uploading, setUploading] = useState(false)

  const move = (index: number, step: number) =>
    onValueChange((images) => {
      const next = [...images]
      const [image] = next.splice(index, 1)
      next.splice(index + step, 0, image)
      return next
    })
  const idle = !disabled && !uploading

  return (
    <div className="grid gap-4">
      {value.length > 0 && (
        <Sortable
          label="Thứ tự ảnh"
          grid
          items={value}
          itemKey={({ id }) => id}
          itemLabel={(image) => image.alt || `ảnh ${value.indexOf(image) + 1}`}
          onReorder={(images) =>
            // An upload that finished during the drag stays, at the end.
            onValueChange((now) => [
              ...images,
              ...now.filter(({ id }) => !images.some((image) => image.id === id)),
            ])
          }
          disabled={disabled || value.length < 2}
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4"
          itemClassName="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2"
        >
          {(image, index) => {
            const name = image.alt || `ảnh ${index + 1}`
            return (
              <>
                <GripArea className={cn('relative', idle && value.length > 1 && 'cursor-grab')}>
                  <img
                    src={imageUrl(image.id)}
                    alt={image.alt}
                    draggable={false}
                    className="aspect-square w-full rounded-md border border-gray-200 bg-gray-50 object-contain dark:border-gray-800 dark:bg-gray-950"
                  />
                  {index === 0 && (
                    <span className="absolute top-1.5 left-1.5 rounded bg-gray-900/80 px-1.5 py-0.5 text-xs font-medium text-white">
                      Chính
                    </span>
                  )}
                </GripArea>
                <Input
                  aria-label={`Mô tả ảnh ${index + 1}`}
                  placeholder="Ảnh này là gì"
                  autoComplete="off"
                  maxLength={200}
                  value={image.alt}
                  onChange={(event) =>
                    onValueChange((images) =>
                      images.map((other) =>
                        other.id === image.id ? { ...other, alt: event.target.value } : other,
                      ),
                    )
                  }
                />
                <div className="flex flex-wrap justify-between">
                  <span className="flex">
                    {value.length > 1 && <Grip label={`Kéo ${name}`} className="max-sm:hidden" />}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Đưa ${name} lên trước`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowLeftIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Đưa ${name} ra sau`}
                      disabled={index === value.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowLeftIcon className="size-4 rotate-180" />
                    </Button>
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Bỏ ${name}`}
                    onClick={() =>
                      onValueChange((images) => images.filter(({ id }) => id !== image.id))
                    }
                  >
                    <CloseIcon />
                  </Button>
                </div>
              </>
            )
          }}
        </Sortable>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <ImageDropzone
        multiple
        room={MAX_IMAGES - value.length}
        disabled={disabled}
        onImage={(image) => onValueChange((images) => [...images, image])}
        onUploading={(now) => {
          setUploading(now)
          onUploading(now)
        }}
      />
    </div>
  )
}
