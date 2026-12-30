import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { useState } from 'react'

import { FormDialog } from '../../components/form-dialog'
import { buttonLook } from '../../components/styles'
import { toast } from '../../components/toaster'
import { UseList } from './file-details'
import { UploadIcon } from './icons'
import { formatSize } from './model'
import type { MediaFile } from './model'

interface Picture {
  blob: File
  url: string
  width: number
  height: number
}

/** Another picture under the same link, so everything that shows it changes with it. */
export function ReplaceDialog({
  file,
  onReplace,
  onClose,
}: {
  file: MediaFile
  onReplace: (blob: Blob, size: [number, number]) => void
  onClose: () => void
}) {
  const [picture, setPicture] = useState<Picture>()
  const read = (blob: File | undefined) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.addEventListener('load', () =>
      setPicture({ blob, url, width: image.naturalWidth, height: image.naturalHeight }),
    )
    image.addEventListener('error', () => toast.error(`Không đọc được ${blob.name}`))
    image.src = url
  }
  const shapeChanges =
    picture && Math.abs(picture.width / picture.height / (file.width / file.height) - 1) > 0.02
  const look = 'aspect-square w-full rounded-md border bg-muted'

  return (
    <FormDialog
      title={`Thay “${file.name}”`}
      submitLabel="Thay ảnh"
      pending={false}
      error={null}
      disabled={!picture}
      onSubmit={() => picture && onReplace(picture.blob, [picture.width, picture.height])}
      onClose={onClose}
    >
      <FileInput
        accept="image/*"
        value={[]}
        onValueChange={([blob]) => read(blob)}
        onReject={([rejected]) =>
          rejected && toast.error(`${rejected.file.name} không phải là ảnh`)
        }
        className="max-w-none"
      >
        <div className="grid grid-cols-2 gap-3 text-sm">
          <figure className="grid content-start gap-1.5">
            <img src={file.url} alt="" className={`${look} border-border object-contain`} />
            <figcaption>
              Ảnh đang có
              <Facts width={file.width} height={file.height} size={file.size} />
            </figcaption>
          </figure>
          <figure className="grid content-start gap-1.5">
            <FileInputDropzone
              pasteTarget="document"
              className={`${look} grid place-items-center overflow-hidden p-0 ${picture ? 'border-border' : 'border-dashed border-input'} data-dragging:border-primary data-dragging:bg-primary-subtle`}
            >
              {picture ? (
                <img src={picture.url} alt="" className="size-full min-h-0 object-contain" />
              ) : (
                <FileInputTrigger {...buttonLook({ variant: 'secondary' })}>
                  <UploadIcon />
                  Chọn ảnh
                </FileInputTrigger>
              )}
            </FileInputDropzone>
            <figcaption>
              Ảnh mới
              {picture ? (
                <Facts width={picture.width} height={picture.height} size={picture.blob.size} />
              ) : (
                <span className="block text-xs text-muted-foreground">Chọn, kéo vào hoặc dán</span>
              )}
            </figcaption>
          </figure>
        </div>
      </FileInput>
      {shapeChanges && (
        <p className="text-sm">
          Hai ảnh khác tỉ lệ, nên ở những khung cố định ảnh mới có thể bị cắt chỗ khác.
        </p>
      )}
      <div className="grid gap-2 text-sm">
        <p className="text-muted-foreground">
          Tên và liên kết giữ nguyên.
          {file.uses.length > 0 && ' Ảnh mới hiện ngay ở:'}
        </p>
        <UseList uses={file.uses} />
      </div>
    </FormDialog>
  )
}

const Facts = ({ width, height, size }: { width: number; height: number; size: number }) => (
  <span className="block text-xs text-muted-foreground tabular-nums">
    {width} × {height}, {formatSize(size)}
  </span>
)
