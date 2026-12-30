import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import type { ReactNode } from 'react'

import { Button } from '../../../../components/button'
import { AlertIcon, CloseIcon, ImagesIcon, PlusIcon } from '../../../../components/icons'
import { toast } from '../../../../components/toaster'
import { Spinner } from '../../../../components/ui'
import { cn } from '../../../../lib/utils'
import type { ImageUpload } from './use-image-uploads'
import { m } from '../../../../lib/text'

export const MAX_IMAGES = 30

/** Takes images dropped or pasted anywhere on its children, or chosen with an `AddImage` in it. */
export function ImageDropzone({
  room,
  disabled,
  onFiles,
  className,
  children,
}: {
  /** How many more the product can have. */
  room: number
  disabled: boolean
  onFiles: (files: Array<File>) => void
  className?: string
  children: ReactNode
}) {
  return (
    <FileInput
      multiple
      accept="image/*"
      // The files go straight to the server, so this holds none itself.
      value={[]}
      disabled={disabled || room <= 0}
      maxFiles={room}
      onReject={(rejected) => {
        if (rejected.some(({ reasons }) => reasons.includes('too-many-files')))
          toast.error(m.products_can_have_up({ max: MAX_IMAGES }))
        for (const { file, reasons } of rejected)
          if (reasons.includes('file-type')) toast.error(m.products_isnt_image({ name: file.name }))
      }}
      onValueChange={(files) => onFiles(files)}
      announcement={({ added }) =>
        added.length > 0 ? m.products_uploading_images({ count: added.length }) : null
      }
      className="max-w-none"
    >
      <FileInputDropzone
        className={cn(
          'data-drag-accept:border-primary data-drag-accept:bg-primary-subtle data-drag-reject:border-danger',
          className,
        )}
      >
        {children}
      </FileInputDropzone>
    </FileInput>
  )
}

/** The look of a dropzone around images: only there while files are dragged over it. */
export const aroundImages =
  '-m-2 block border-transparent p-2 text-start text-foreground data-dragging:border-input'

const tileLook =
  'aspect-square h-auto w-full flex-col border-dashed px-1 text-center whitespace-normal'

/** Opens the file picker. A tile the size of the images beside it, or a button. */
export function AddImage({ tile = false, children }: { tile?: boolean; children: ReactNode }) {
  return (
    <FileInputTrigger className={tile ? tileLook : 'mt-0! bg-surface'}>
      <PlusIcon />
      {children}
    </FileInputTrigger>
  )
}

/** Opens the media library, in the same two looks. */
export function FromLibrary({
  tile = false,
  disabled,
  onClick,
}: {
  tile?: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button disabled={disabled} onClick={onClick} className={tile ? tileLook : 'bg-surface'}>
      <ImagesIcon />
      {m.media_from_library()}
    </Button>
  )
}

/** Stands where the image will be. A failed one stays until someone tries again or drops it. */
export function UploadTile({
  upload,
  onRetry,
  onDismiss,
}: {
  upload: ImageUpload
  onRetry: () => void
  onDismiss: () => void
}) {
  const { file, state, error } = upload
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-1">
      <div
        className={cn(
          'relative flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-md border p-2 text-center text-xs',
          state === 'failed'
            ? 'border-danger bg-danger-subtle text-danger'
            : 'border-border bg-muted text-muted-foreground',
        )}
      >
        {state === 'uploading' && <Spinner />}
        {state === 'failed' ? (
          <>
            <AlertIcon className="size-4 shrink-0 pointer-coarse:hidden" />
            <p role="alert" className="line-clamp-3 pointer-coarse:mt-8" title={error}>
              <span className="sr-only">{file.name}: </span>
              {error}
            </p>
            <Button aria-label={m.products_try_again({ name: file.name })} onClick={onRetry}>
              {m.try_again()}
            </Button>
          </>
        ) : (
          <span>{state === 'uploading' ? m.products_uploading() : m.products_waiting()}</span>
        )}
        {state !== 'uploading' && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={m.remove_name({ name: file.name })}
            onClick={onDismiss}
            className="absolute top-1 right-1"
          >
            <CloseIcon />
          </Button>
        )}
      </div>
      <span className="truncate text-xs text-muted-foreground" title={file.name}>
        {file.name}
      </span>
    </div>
  )
}
