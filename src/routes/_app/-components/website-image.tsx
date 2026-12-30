import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { useId, useRef, useState } from 'react'
import type { Ref } from 'react'
import { flushSync } from 'react-dom'

import { Button } from '../../../components/button'
import { ErrorText } from '../../../components/form-fields'
import { PlusIcon } from '../../../components/icons'
import { toast } from '../../../components/toaster'
import { Spinner } from '../../../components/ui'
import { imageUrl } from '../../../features/products/model'
import { uploadWebsiteImage } from '../../../features/website/api'
import { m } from '../../../lib/text'
import { cn, errorMessage } from '../../../lib/utils'

/** One image, by its id: to upload, change and take away. It's uploaded before the form is saved. */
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
  const box = useRef<HTMLDivElement>(null)
  const [uploading, setUploading] = useState(false)
  const upload = async (file: File) => {
    setUploading(true)
    onUploading(true)
    try {
      onValueChange((await uploadWebsiteImage(file)).id)
    } catch (cause) {
      toast.error(errorMessage(cause))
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
        onReject={([{ file }]) => toast.error(m.products_isnt_image({ name: file.name }))}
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
              <FileInputTrigger
                ref={buttonRef}
                className="mt-0! bg-surface"
                aria-describedby={`${id}-hint`}
              >
                <PlusIcon />
                {m.website_upload()}
              </FileInputTrigger>
            )
          )}
        </FileInputDropzone>
        {value !== null && !readOnly && (
          <div className="flex flex-wrap gap-2">
            <FileInputTrigger className="mt-0! bg-surface">
              {m.website_change_image()}
            </FileInputTrigger>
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
