import { useMutation } from '@tanstack/react-query'
import { cropImage } from '@ui-sdk/core/image'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import {
  ImageCropper,
  ImageCropperFlip,
  ImageCropperGrid,
  ImageCropperHandle,
  ImageCropperImage,
  ImageCropperRotate,
  ImageCropperSelection,
  ImageCropperViewport,
} from '@ui-sdk/react/image-cropper'
import type { ImageCrop } from '@ui-sdk/react/image-cropper'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { useState } from 'react'

import { Button } from '../../components/button'
import { toast } from '../../components/toaster'
import { BusyLabel } from '../../components/ui'
import { counted } from '../../lib/format'
import { m } from '../../lib/text'
import { errorMessage } from '../../lib/utils'
import { imageUrl } from '../products/model'
import { addImage, replaceImage } from './api'
import { FlipIcon, RotateIcon } from './icons'
import { formatPixels, nameOf } from './model'
import type { MediaImage } from './model'

const ratios = [
  ['free', m.media_ratio_free(), undefined],
  ['square', m.media_ratio_square(), 1],
  ['4:3', '4:3', 4 / 3],
  ['3:4', '3:4', 3 / 4],
  ['banner', m.media_ratio_banner(), 12 / 5],
] as const

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const

const whole = ({ width, height }: ImageCrop) => ({
  width: Math.round(width),
  height: Math.round(height),
})

/** Safari can't write WebP and makes a PNG instead, which is many times larger for a photo. */
async function cut(image: MediaImage, crop: ImageCrop) {
  const src = imageUrl(image.id)
  try {
    const file = await cropImage(src, crop, { type: 'image/webp', quality: 0.9 })
    return file.type === 'image/png' && image.contentType === 'image/jpeg'
      ? await cropImage(src, crop, { type: 'image/jpeg', quality: 0.9 })
      : file
  } catch {
    throw new Error(m.your_browser_cant_read())
  }
}

export function CropDialog({
  image,
  onSaved,
  onClose,
}: {
  image: MediaImage
  /** With the new image, or with the one that took the place of this one. */
  onSaved: (id: string) => void
  onClose: () => void
}) {
  const [ratio, setRatio] = useState<string>('free')
  const [crop, setCrop] = useState<ImageCrop>()
  const add = useMutation(addImage())
  const replace = useMutation(replaceImage(image.id))
  const [cutting, setCutting] = useState(false)
  const pending = cutting || add.isPending || replace.isPending

  const save = async (original: boolean) => {
    if (!crop) return
    setCutting(true)
    try {
      const body = await cut(image, crop)
      const saved = await (original
        ? replace.mutateAsync(body)
        : add.mutateAsync({
            body,
            name: m.media_cropped_name({ name: nameOf(image) }).slice(0, 200),
            folderId: image.folderId,
          }))
      toast.success(original ? m.media_replaced() : m.media_saved_as_new())
      onSaved(saved.id)
    } catch (cause) {
      toast.error(errorMessage(cause))
    }
    setCutting(false)
  }
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!pending) onClose()
      }}
      closeOnOutsidePress={false}
    >
      <DialogBackdrop />
      <DialogContent container={document.body} className="max-w-2xl sm:w-full">
        <DialogTitle>{m.media_crop_title()}</DialogTitle>
        <ImageCropper
          aria-label={m.media_crop_area()}
          src={imageUrl(image.id)}
          aspectRatio={ratios.find(([value]) => value === ratio)?.[2]}
          minWidth={32}
          minHeight={32}
          crop={crop}
          onCropChange={setCrop}
          className="max-w-none"
        >
          <ImageCropperViewport className="aspect-auto h-[min(50dvh,26rem)] p-4 max-sm:h-[min(36dvh,26rem)]">
            <ImageCropperImage
              alt={nameOf(image)}
              onError={() => {
                toast.error(m.media_couldnt_open())
                onClose()
              }}
            />
            <ImageCropperSelection>
              <ImageCropperGrid />
            </ImageCropperSelection>
            {handles.map((position) => (
              <ImageCropperHandle key={position} position={position} />
            ))}
          </ImageCropperViewport>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              aria-label={m.media_ratio()}
              value={ratio}
              onValueChange={(next) => next && setRatio(next)}
              className="max-sm:w-full [&_[data-slot=segmented-control-item]]:max-sm:px-1.5"
            >
              <SegmentedControlIndicator />
              {ratios.map(([value, label]) => (
                <SegmentedControlItem key={value} value={value}>
                  {label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            <ImageCropperRotate render={<Button />}>
              <RotateIcon />
              {m.media_turn()}
            </ImageCropperRotate>
            <ImageCropperFlip render={<Button />}>
              <FlipIcon />
              {m.media_flip()}
            </ImageCropperFlip>
            {crop && (
              <span className="ml-auto text-sm text-muted-foreground tabular-nums">
                {formatPixels(whole(crop))} px
              </span>
            )}
          </div>
        </ImageCropper>
        {image.uses > 0 && (
          <p className="text-sm text-muted-foreground">
            {m.media_replacing_changes({ count: counted(image.uses) })}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <DialogClose disabled={pending} className="mr-auto">
            {m.cancel()}
          </DialogClose>
          <Button disabled={pending || !crop} onClick={() => save(true)}>
            <BusyLabel busy={replace.isPending}>{m.media_replace_original()}</BusyLabel>
          </Button>
          <Button variant="primary" disabled={pending || !crop} onClick={() => save(false)}>
            <BusyLabel busy={add.isPending}>{m.media_save_as_new()}</BusyLabel>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
