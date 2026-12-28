import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import type { ReactNode } from 'react'

import { Button } from '../../../../components/button'
import { AlertIcon, CloseIcon, PlusIcon } from '../../../../components/icons'
import { toast } from '../../../../components/toaster'
import { Spinner } from '../../../../components/ui'
import { cn } from '../../../../lib/utils'
import type { ImageUpload } from './use-image-uploads'
import { t } from '../../../../lib/text'

export const MAX_IMAGES = 30

/** Takes images dropped or pasted anywhere on its children, or chosen with an `AddImage` in it. */
export function ImageDropzone({
  room,
  multiple = false,
  disabled,
  onFiles,
  className,
  children,
}: {
  /** How many more the product can have. */
  room: number
  multiple?: boolean
  disabled: boolean
  onFiles: (files: Array<File>) => void
  className?: string
  children: ReactNode
}) {
  return (
    <FileInput
      multiple={multiple}
      accept="image/*"
      // The files go straight to the server, so this holds none itself.
      value={[]}
      disabled={disabled || room <= 0}
      maxFiles={multiple ? room : 1}
      onReject={(rejected) => {
        if (rejected.some(({ reasons }) => reasons.includes('too-many-files')))
          toast.error(
            multiple
              ? t('Mỗi sản phẩm có tối đa {max} ảnh.', { max: MAX_IMAGES })
              : t('Chỉ thêm được từng ảnh một.'),
          )
        for (const { file, reasons } of rejected)
          if (reasons.includes('file-type'))
            toast.error(t('{name} không phải là ảnh.', { name: file.name }))
      }}
      onValueChange={(files) => onFiles(files)}
      announcement={({ added }) =>
        added.length > 0 ? t('Đang tải lên {count} ảnh.', { count: added.length }) : null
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

/** Opens the file picker. A tile the size of the images beside it, or a button. */
export function AddImage({ tile = false, children }: { tile?: boolean; children: ReactNode }) {
  return (
    <FileInputTrigger
      className={
        tile
          ? 'aspect-square h-auto w-full flex-col border-dashed px-1 text-center whitespace-normal'
          : 'mt-0! bg-surface'
      }
    >
      <PlusIcon />
      {children}
    </FileInputTrigger>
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
            <Button aria-label={t('Thử lại {name}', { name: file.name })} onClick={onRetry}>
              {t('Thử lại')}
            </Button>
          </>
        ) : (
          <span>{state === 'uploading' ? t('Đang tải lên') : t('Đang chờ')}</span>
        )}
        {state !== 'uploading' && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('Bỏ {name}', { name: file.name })}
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
