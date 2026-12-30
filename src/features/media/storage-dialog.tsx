import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'

import { buttonLook } from '../../components/styles'
import type { LibraryData } from './library'
import { formatSize } from './model'
import type { Storage } from './model'

export const storageName: Record<Storage, string> = {
  s3: 'S3',
  local: 'ổ đĩa của server',
}

const about: Record<Storage, [title: string, text: string]> = {
  s3: [
    'S3',
    'Amazon S3 hoặc dịch vụ tương thích: Cloudflare R2, MinIO… Hợp khi có nhiều ảnh hoặc chạy nhiều server.',
  ],
  local: [
    'Ổ đĩa của server',
    'Ảnh nằm trong một thư mục trên chính server chạy cửa hàng. Không cần dịch vụ ngoài, nhớ sao lưu thư mục đó.',
  ],
}

export function StorageDialog({ data, onClose }: { data: LibraryData; onClose: () => void }) {
  const size = data.files.reduce((sum, file) => sum + file.size, 0)
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent container={document.body} className="max-w-lg sm:w-full">
        <DialogTitle>Nơi lưu ảnh</DialogTitle>
        <DialogDescription>
          {data.files.length} ảnh, {formatSize(size)}. Khi đổi nơi lưu, ảnh cũ tự chuyển sang và
          liên kết của ảnh giữ nguyên.
        </DialogDescription>
        <RadioGroup
          aria-label="Nơi lưu ảnh"
          value={data.storage}
          onValueChange={(next) => data.onStorageChange(next as Storage)}
          className="grid gap-2"
        >
          {(['s3', 'local'] as const).map((value) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 text-sm has-data-checked:border-primary has-data-checked:bg-primary-subtle"
            >
              <Radio value={value} className="mt-0.5 shrink-0">
                <RadioIndicator />
              </Radio>
              <span className="grid gap-0.5">
                <span className="font-medium">{about[value][0]}</span>
                <span className="text-muted-foreground">{about[value][1]}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
        <p className="text-sm text-muted-foreground">
          Ở bản thật, người cài đặt server chọn nơi lưu và điền khóa S3 trong file cấu hình, nên
          khóa không bao giờ hiện trên trang quản trị.
        </p>
        <div className="flex justify-end">
          <DialogClose {...buttonLook({ variant: 'primary' })}>Xong</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
