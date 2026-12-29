import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'

import { Button } from '../../../../components/button'
import { TextField } from '../../../../components/form-fields'
import { ChevronLeftIcon, ChevronRightIcon } from '../../../../components/icons'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage } from '../../../../features/products/model'
import { t } from '../../../../lib/text'

/** Shows an image large, to describe it. The others are a press away. */
export function ImageDialog({
  images,
  index,
  onShow,
  onDescribe,
  onMakeMain,
  onRemove,
  onClose,
}: {
  images: ReadonlyArray<ProductImage>
  index: number
  onShow: (id: string) => void
  onDescribe: (alt: string) => void
  onMakeMain: () => void
  onRemove: () => void
  onClose: () => void
}) {
  const image = images[index]
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      {/* Outside the product's form, whose buttons and fields it would join. */}
      <DialogContent container={document.body} className="max-w-2xl sm:w-full">
        <DialogTitle>
          {t('Ảnh {number} trên {total}', { number: index + 1, total: images.length })}
          {index === 0 && t(', ảnh chính')}
        </DialogTitle>
        <div className="relative">
          <img
            src={imageUrl(image.id)}
            alt={image.alt}
            className="h-[min(50dvh,30rem)] w-full rounded-md border border-border bg-canvas object-contain"
          />
          {images.length > 1 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-between p-2 *:pointer-events-auto">
              <Button
                aria-label={t('Ảnh trước')}
                disabled={index === 0}
                onClick={() => onShow(images[index - 1].id)}
              >
                <ChevronLeftIcon />
              </Button>
              <Button
                aria-label={t('Ảnh sau')}
                disabled={index === images.length - 1}
                onClick={() => onShow(images[index + 1].id)}
              >
                <ChevronRightIcon />
              </Button>
            </div>
          )}
        </div>
        <TextField
          key={image.id}
          label={t('Mô tả ảnh')}
          hint={t('Dành cho người không xem được ảnh và công cụ tìm kiếm.')}
          placeholder={t('Áo thun trắng, mặt trước')}
          autoComplete="off"
          maxLength={200}
          value={image.alt}
          onChange={(event) => onDescribe(event.target.value)}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onRemove} className="mr-auto text-danger">
            {t('Bỏ ảnh')}
          </Button>
          {index > 0 && <Button onClick={onMakeMain}>{t('Đặt làm ảnh chính')}</Button>}
          <DialogClose data-variant="solid">{t('Xong')}</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
