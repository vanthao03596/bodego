import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'

import { Button } from '../../components/button'
import { Library } from './library'
import type { LibraryData } from './library'

interface MediaPickerProps {
  data: LibraryData
  title: string
  single?: boolean
  onPick: (ids: Array<string>) => void
  onClose: () => void
}

/** The library in a dialog, wherever something needs an image. */
export function MediaPicker({ data, title, single = false, onPick, onClose }: MediaPickerProps) {
  const [selected, setSelected] = useState<Array<string>>([])
  return (
    <Dialog open onOpenChange={onClose} closeOnOutsidePress={false}>
      <DialogBackdrop />
      <DialogContent
        container={document.body}
        className="flex h-[min(46rem,calc(100dvh-2rem))] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="border-b border-border px-5 py-3.5">{title}</DialogTitle>
        <div className="min-h-0 flex-1">
          <Library
            data={data}
            selected={selected}
            onSelectedChange={setSelected}
            picking
            single={single}
          />
        </div>
        <footer className="flex items-center gap-2 border-t border-border px-4 py-3">
          <p role="status" className="text-sm whitespace-nowrap text-muted-foreground">
            {selected.length > 0 ? `Đã chọn ${selected.length} ảnh` : 'Chưa chọn ảnh nào'}
          </p>
          <div className="mr-auto flex min-w-0 items-center gap-1.5 overflow-hidden max-sm:invisible">
            {/* They can be in other folders than the one on screen. */}
            {selected.slice(-8).map((id) => (
              <img
                key={id}
                src={data.files.find((file) => file.id === id)?.url}
                alt=""
                className="size-8 shrink-0 rounded-sm border border-border bg-muted object-contain"
              />
            ))}
          </div>
          <DialogClose>Hủy</DialogClose>
          <Button
            variant="primary"
            disabled={selected.length === 0}
            onClick={() => onPick(selected)}
          >
            {single || selected.length === 0 ? 'Dùng ảnh này' : `Thêm ${selected.length} ảnh`}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
