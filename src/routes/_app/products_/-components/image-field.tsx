import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { Input } from '@ui-sdk/react/input'
import { useMutation } from '@tanstack/react-query'

import { Button } from '../../../../components/button'
import { ArrowLeftIcon, CloseIcon, PlusIcon } from '../../../../components/icons'
import { Grip, GripArea, Sortable } from '../../../../components/sortable'
import { toast } from '../../../../components/toaster'
import { Spinner } from '../../../../components/ui'
import { cn, errorMessage } from '../../../../lib/utils'
import { uploadImage } from '../../../../features/products/api'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'

const MAX_IMAGES = 30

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
  const upload = useMutation({
    mutationFn: async (files: Array<File>) => {
      // One at a time: decoding many large photos at once can crash a phone's browser.
      for (const file of files) {
        try {
          const { id } = await uploadImage(file)
          onValueChange((images) => [...images, { id, alt: '' }])
        } catch (cause) {
          toast.error(`${file.name}: ${errorMessage(cause)}`)
        }
      }
    },
    onMutate: () => onUploading(true),
    onSettled: () => onUploading(false),
  })
  const room = MAX_IMAGES - value.length

  const move = (index: number, step: number) =>
    onValueChange((images) => {
      const next = [...images]
      const [image] = next.splice(index, 1)
      next.splice(index + step, 0, image)
      return next
    })
  const idle = !disabled && !upload.isPending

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
          itemClassName="grid min-w-0 content-start gap-2"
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
                <div className="flex justify-between">
                  <span className="flex">
                    {value.length > 1 && <Grip label={`Kéo ${name}`} />}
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
      <FileInput
        multiple
        accept="image/*"
        // The files go straight to the server, so this holds none itself.
        value={[]}
        disabled={!idle || room === 0}
        maxFiles={room}
        onReject={(rejected) => {
          if (rejected.some(({ reasons }) => reasons.includes('too-many-files')))
            toast.error(`Mỗi sản phẩm có tối đa ${MAX_IMAGES} ảnh.`)
          for (const { file, reasons } of rejected)
            if (reasons.includes('file-type')) toast.error(`${file.name} không phải là ảnh.`)
        }}
        onValueChange={(files) => upload.mutate(files)}
        className="max-w-none"
      >
        <FileInputDropzone className="p-4">
          <FileInputTrigger className="mt-0! bg-(--ui-background)">
            {upload.isPending ? <Spinner className="size-3.5" /> : <PlusIcon />}
            {upload.isPending ? 'Đang tải lên' : 'Thêm ảnh'}
          </FileInputTrigger>
          <span>hoặc thả ảnh vào đây</span>
        </FileInputDropzone>
      </FileInput>
    </div>
  )
}
