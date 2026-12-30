import { useQueryClient } from '@tanstack/react-query'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { useId, useRef, useState } from 'react'
import type { Ref } from 'react'
import { flushSync } from 'react-dom'

import { Button } from '../../../components/button'
import { ErrorText } from '../../../components/form-fields'
import { ImagesIcon, PlusIcon } from '../../../components/icons'
import { toast } from '../../../components/toaster'
import { Spinner } from '../../../components/ui'
import { refreshImages, uploadImage } from '../../../features/media/api'
import { MediaPicker } from '../../../features/media/picker'
import { imageUrl } from '../../../features/products/model'
import { m } from '../../../lib/text'
import { cn, errorMessage } from '../../../lib/utils'

/** One image, by its id: to upload or choose from the library, change and take away. It's uploaded before the form is saved. */
export function WebsiteImageField({
  label,
  hint,
  error,
  value,
  onValueChange,
  onUploading,
  readOnly,
  disabled,
  buttonRef,
  background,
  className,
}: {
  label: string
  hint: string
  error?: string
  value: string | null
  onValueChange: (id: string | null) => void
  /** Saving has to wait until it's `false` again. */
  onUploading: (uploading: boolean) => void
  readOnly: boolean
  disabled: boolean
  /** To go to the field from elsewhere. */
  buttonRef?: Ref<HTMLButtonElement>
  /** The color that customers see behind it, for one that is see-through. */
  background?: string
  /** The size of the box. */
  className: string
}) {
  const id = useId()
  const client = useQueryClient()
  const box = useRef<HTMLDivElement>(null)
  const [uploading, setUploading] = useState(false)
  const [picking, setPicking] = useState(false)
  const upload = async (file: File) => {
    toast.dismiss(id)
    setUploading(true)
    onUploading(true)
    try {
      onValueChange((await uploadImage(file)).id)
      void refreshImages(client)
    } catch (cause) {
      toast.error(errorMessage(cause), id)
    }
    setUploading(false)
    onUploading(false)
  }
  return (
    <div ref={box} role="group" aria-labelledby={id} className="grid content-start gap-1.5">
      <span id={id} className="text-sm font-medium">
        {label}
      </span>
      <FileInput
        accept="image/*"
        // The file goes straight to the server, so this holds none itself.
        value={[]}
        disabled={disabled || uploading}
        onReject={([{ file }]) => toast.error(m.products_isnt_image({ name: file.name }), id)}
        onValueChange={([file]) => void upload(file)}
        className="max-w-none gap-2"
      >
        <FileInputDropzone
          className={cn(
            'relative flex items-center justify-center overflow-hidden rounded-md border border-input bg-muted p-0 data-drag-accept:border-primary data-drag-accept:bg-primary-subtle',
            value === null && 'border-dashed bg-transparent',
            error !== undefined && 'border-danger',
            className,
          )}
          style={{ backgroundColor: value === null ? undefined : background }}
        >
          {value !== null && (
            <img
              src={imageUrl(value)}
              alt=""
              className="absolute inset-0 size-full object-contain"
            />
          )}
          {uploading ? (
            <span className="relative flex items-center gap-2 rounded-md bg-surface px-3 py-1.5 text-sm">
              <Spinner />
              {m.products_uploading()}
            </span>
          ) : (
            value === null &&
            !readOnly && (
              <div className="flex flex-wrap justify-center gap-2 p-2">
                <FileInputTrigger
                  ref={buttonRef}
                  className="mt-0! bg-surface"
                  aria-describedby={`${id}-hint`}
                >
                  <PlusIcon />
                  {m.website_upload()}
                </FileInputTrigger>
                <Button className="bg-surface" disabled={disabled} onClick={() => setPicking(true)}>
                  <ImagesIcon />
                  {m.media_from_library()}
                </Button>
              </div>
            )
          )}
        </FileInputDropzone>
        {value !== null && !readOnly && (
          <div className="flex flex-wrap gap-2">
            <FileInputTrigger className="mt-0! bg-surface">
              {m.website_change_image()}
            </FileInputTrigger>
            <Button disabled={disabled || uploading} onClick={() => setPicking(true)}>
              {m.media_from_library()}
            </Button>
            <Button
              variant="ghost"
              disabled={uploading}
              onClick={() => {
                flushSync(() => onValueChange(null))
                // This button is gone now, and with it the place of who uses the keyboard.
                box.current?.querySelector('button')?.focus()
              }}
            >
              {m.website_remove_image()}
            </Button>
          </div>
        )}
      </FileInput>
      {picking && (
        <MediaPicker
          title={m.media_choose_image()}
          onPick={([chosen]) => onValueChange(chosen)}
          onClose={() => setPicking(false)}
        />
      )}
      {error ? (
        <div id={`${id}-hint`}>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  )
}
