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
import { FlipIcon, RotateIcon } from './icons'
import type { MediaFile } from './model'

const ratios = [
  ['free', 'Tự do', undefined],
  ['square', 'Vuông', 1],
  ['4:3', '4:3', 4 / 3],
  ['3:4', '3:4', 3 / 4],
  ['banner', 'Banner', 3],
] as const

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const

export function CropDialog({
  file,
  onSave,
  onClose,
}: {
  file: MediaFile
  onSave: (blob: Blob, size: [number, number], replace: boolean) => void
  onClose: () => void
}) {
  const [ratio, setRatio] = useState<string>('free')
  const [crop, setCrop] = useState<ImageCrop>()
  const save = async (replace: boolean) => {
    if (!crop) return
    try {
      const cut = await cropImage(file.url, crop, { type: 'image/webp', quality: 0.9 })
      onSave(cut, [Math.round(crop.width), Math.round(crop.height)], replace)
    } catch {
      toast.error('Trình duyệt không đọc được ảnh này')
    }
  }
  return (
    <Dialog open onOpenChange={onClose} closeOnOutsidePress={false}>
      <DialogBackdrop />
      <DialogContent container={document.body} className="max-w-2xl sm:w-full">
        <DialogTitle>Cắt, xoay ảnh</DialogTitle>
        <ImageCropper
          aria-label="Vùng giữ lại"
          src={file.url}
          aspectRatio={ratios.find(([value]) => value === ratio)?.[2]}
          minWidth={32}
          minHeight={32}
          crop={crop}
          onCropChange={setCrop}
          className="max-w-none"
        >
          <ImageCropperViewport className="aspect-auto h-[min(50dvh,26rem)] p-4">
            <ImageCropperImage alt={file.name} />
            <ImageCropperSelection>
              <ImageCropperGrid />
            </ImageCropperSelection>
            {handles.map((position) => (
              <ImageCropperHandle key={position} position={position} />
            ))}
          </ImageCropperViewport>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              aria-label="Tỉ lệ"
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
              Xoay
            </ImageCropperRotate>
            <ImageCropperFlip render={<Button />}>
              <FlipIcon />
              Lật
            </ImageCropperFlip>
            {crop && (
              <span className="ml-auto text-sm text-muted-foreground tabular-nums">
                {Math.round(crop.width)} × {Math.round(crop.height)} px
              </span>
            )}
          </div>
        </ImageCropper>
        {file.uses.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Ảnh đang dùng ở {file.uses.length} nơi. “Thay ảnh gốc” sẽ đổi ở tất cả những nơi đó.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <DialogClose className="mr-auto">Hủy</DialogClose>
          <Button onClick={() => save(true)}>Thay ảnh gốc</Button>
          <Button variant="primary" onClick={() => save(false)}>
            Lưu thành ảnh mới
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
