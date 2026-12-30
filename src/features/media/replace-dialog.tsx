import { useMutation, useQuery } from '@tanstack/react-query'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { useEffect, useState } from 'react'

import { FormDialog } from '../../components/form-dialog'
import { buttonLook } from '../../components/styles'
import { toast } from '../../components/toaster'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { imageUrl } from '../products/model'
import { imageQuery, replaceImage } from './api'
import { UseList } from './file-details'
import { UploadIcon } from './icons'
import { formatPixels, formatSize, nameOf } from './model'
import type { MediaImage } from './model'

interface Picture {
  file: File
  url: string
  width: number
  height: number
}

/** Another picture with the same name and link, so everything that shows it changes with it. */
export function ReplaceDialog({
  image,
  onReplaced,
  onClose,
}: {
  image: MediaImage
  onReplaced: (id: string) => void
  onClose: () => void
}) {
  const [picture, setPicture] = useState<Picture>()
  const { data } = useQuery(imageQuery(image.id))
  const replace = useMutation(replaceImage(image.id))
  const url = picture?.url
  useEffect(() => () => URL.revokeObjectURL(url ?? ''), [url])

  const read = async (file: File) => {
    try {
      const { width, height, close } = await createImageBitmap(file).then((bitmap) => ({
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      }))
      close()
      setPicture({ file, url: URL.createObjectURL(file), width, height })
    } catch {
      toast.error(m.your_browser_cant_read())
    }
  }
  const shapeChanges =
    picture &&
    image.width > 0 &&
    Math.abs(picture.width / picture.height / (image.width / image.height) - 1) > 0.02
  const look = 'aspect-square w-full rounded-md border bg-muted'

  return (
    <FormDialog
      title={m.media_replace_name({ name: nameOf(image) })}
      submitLabel={m.media_replace()}
      pending={replace.isPending}
      error={replace.error}
      disabled={!picture}
      onSubmit={() =>
        picture &&
        replace.mutate(picture.file, {
          onSuccess: ({ id }) => {
            toast.success(m.media_replaced())
            onReplaced(id)
          },
        })
      }
      onClose={onClose}
    >
      <FileInput
        accept="image/*"
        value={[]}
        disabled={replace.isPending}
        onValueChange={([file]) => void read(file)}
        onReject={([{ file }]) => toast.error(m.products_isnt_image({ name: file.name }))}
        className="max-w-none"
      >
        <div className="grid grid-cols-2 gap-3 text-sm">
          <figure className="grid content-start gap-1.5">
            <img
              src={`${imageUrl(image.id)}?size=preview`}
              alt=""
              className={cn(look, 'border-border object-contain')}
            />
            <figcaption>
              {m.media_image_now()}
              <Facts pixels={image} size={image.size} />
            </figcaption>
          </figure>
          <figure className="grid content-start gap-1.5">
            <FileInputDropzone
              pasteTarget="document"
              className={cn(
                look,
                'grid place-items-center overflow-hidden p-0 data-dragging:border-primary data-dragging:bg-primary-subtle',
                picture ? 'border-border' : 'border-dashed border-input',
              )}
            >
              {picture ? (
                <img src={picture.url} alt="" className="size-full min-h-0 object-contain" />
              ) : (
                <FileInputTrigger {...buttonLook({ variant: 'secondary' })}>
                  <UploadIcon />
                  {m.media_choose_image()}
                </FileInputTrigger>
              )}
            </FileInputDropzone>
            <figcaption>
              {m.media_new_image()}
              {picture ? (
                <Facts pixels={picture} size={picture.file.size} />
              ) : (
                <span className="block text-xs text-muted-foreground">
                  {m.media_choose_drop_or_paste()}
                </span>
              )}
            </figcaption>
            {picture && (
              <FileInputTrigger
                {...buttonLook({ variant: 'ghost', size: 'sm' })}
                className="flush-l justify-self-start"
              >
                {m.media_choose_another()}
              </FileInputTrigger>
            )}
          </figure>
        </div>
      </FileInput>
      {shapeChanges && <p className="text-sm">{m.media_other_shape()}</p>}
      <div className="grid gap-2 text-sm">
        <p className="text-muted-foreground">
          {image.uses > 0 ? m.media_replace_shows_in() : m.media_replace_keeps()}
        </p>
        {image.uses > 0 && data && <UseList uses={data.usedBy} total={data.uses} />}
      </div>
    </FormDialog>
  )
}

const Facts = ({ pixels, size }: { pixels: { width: number; height: number }; size: number }) => (
  <span className="block text-xs text-muted-foreground tabular-nums">
    {[formatPixels(pixels), formatSize(size)].filter(Boolean).join(', ')}
  </span>
)
