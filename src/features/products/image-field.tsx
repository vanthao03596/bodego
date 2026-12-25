import { useMutation } from '@tanstack/react-query'
import { useId, useRef } from 'react'

import { Button } from '../../components/button'
import { ArrowLeftIcon, CloseIcon, PlusIcon } from '../../components/icons'
import { inputStyles } from '../../components/styles'
import { toast } from '../../components/toaster'
import { Spinner } from '../../components/ui'
import { cn, errorMessage } from '../../lib/utils'
import { uploadImage } from './api'
import { imageUrl } from './model'
import type { ProductImage } from './model'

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
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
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
  const add = (files: Array<File>) => {
    const room = MAX_IMAGES - value.length
    if (files.length > room) toast.error(`A product can have ${MAX_IMAGES} images.`)
    if (files.length > 0 && room > 0) upload.mutate(files.slice(0, room))
  }

  const move = (index: number, step: number) =>
    onValueChange((images) => {
      const next = [...images]
      const [image] = next.splice(index, 1)
      next.splice(index + step, 0, image)
      return next
    })
  const idle = !disabled && !upload.isPending

  return (
    // Dropping files is a shortcut for the button, which keyboards can reach.
    <div
      className="grid gap-4"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        if (idle) add([...event.dataTransfer.files])
      }}
    >
      {value.length > 0 && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {value.map((image, index) => {
            const name = image.alt || `image ${index + 1}`
            return (
              <li key={image.id} className="grid min-w-0 content-start gap-2">
                <div className="relative">
                  <img
                    src={imageUrl(image.id)}
                    alt={image.alt}
                    className="aspect-square w-full rounded-md border border-gray-200 bg-gray-50 object-contain dark:border-gray-800 dark:bg-gray-950"
                  />
                  {index === 0 && (
                    <span className="absolute top-1.5 left-1.5 rounded bg-gray-900/80 px-1.5 py-0.5 text-xs font-medium text-white">
                      Main
                    </span>
                  )}
                </div>
                <input
                  aria-label={`Description of image ${index + 1}`}
                  placeholder="What it shows"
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
                  className={cn(inputStyles, 'w-full')}
                />
                <div className="flex justify-between">
                  <span className="flex">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${name} earlier`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowLeftIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${name} later`}
                      disabled={index === value.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowLeftIcon className="size-4 rotate-180" />
                    </Button>
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${name}`}
                    onClick={() =>
                      onValueChange((images) => images.filter(({ id }) => id !== image.id))
                    }
                  >
                    <CloseIcon />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <input
        ref={input}
        id={inputId}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Images to add"
        onChange={(event) => {
          add([...(event.target.files ?? [])])
          event.target.value = '' // So the same file can be chosen again.
        }}
      />
      <Button
        size="sm"
        className="justify-self-start"
        disabled={!idle || value.length >= MAX_IMAGES}
        onClick={() => input.current?.click()}
      >
        {upload.isPending ? <Spinner className="size-3.5" /> : <PlusIcon />}
        {upload.isPending ? 'Uploading' : 'Add images'}
      </Button>
    </div>
  )
}
