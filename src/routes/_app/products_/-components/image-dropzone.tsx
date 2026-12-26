import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { useMutation } from '@tanstack/react-query'

import { PlusIcon } from '../../../../components/icons'
import { toast } from '../../../../components/toaster'
import { Spinner } from '../../../../components/ui'
import { errorMessage } from '../../../../lib/utils'
import { uploadImage } from '../../../../features/products/api'
import type { ProductImage } from '../../../../features/products/model'

export const MAX_IMAGES = 30

/** Uploads images at once, before the form is saved, and hands over each one. */
export function ImageDropzone({
  room,
  multiple = false,
  disabled,
  onImage,
  onUploading,
}: {
  /** How many more the product can have. */
  room: number
  multiple?: boolean
  disabled: boolean
  onImage: (image: ProductImage) => void
  onUploading: (uploading: boolean) => void
}) {
  const upload = useMutation({
    mutationFn: async (files: Array<File>) => {
      // One at a time: decoding many large photos at once can crash a phone's browser.
      for (const file of files) {
        try {
          const { id } = await uploadImage(file)
          onImage({ id, alt: '' })
        } catch (cause) {
          toast.error(`${file.name}: ${errorMessage(cause)}`)
        }
      }
    },
    onMutate: () => onUploading(true),
    onSettled: () => onUploading(false),
  })

  return (
    <FileInput
      multiple={multiple}
      accept="image/*"
      // The files go straight to the server, so this holds none itself.
      value={[]}
      disabled={disabled || upload.isPending || room <= 0}
      maxFiles={multiple ? room : 1}
      onReject={(rejected) => {
        if (rejected.some(({ reasons }) => reasons.includes('too-many-files')))
          toast.error(
            multiple ? `Mỗi sản phẩm có tối đa ${MAX_IMAGES} ảnh.` : 'Chỉ thêm được từng ảnh một.',
          )
        for (const { file, reasons } of rejected)
          if (reasons.includes('file-type')) toast.error(`${file.name} không phải là ảnh.`)
      }}
      onValueChange={(files) => upload.mutate(files)}
      className="max-w-none"
    >
      <FileInputDropzone className="p-4">
        <FileInputTrigger className="mt-0! bg-(--ui-background)">
          {upload.isPending ? <Spinner className="size-3.5" /> : <PlusIcon />}
          {upload.isPending ? 'Đang tải lên' : multiple ? 'Thêm ảnh' : 'Tải ảnh mới'}
        </FileInputTrigger>
        <span>hoặc thả ảnh vào đây</span>
      </FileInputDropzone>
    </FileInput>
  )
}
