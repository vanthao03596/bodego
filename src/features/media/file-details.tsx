import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'

import { Button } from '../../components/button'
import { TextField } from '../../components/form-fields'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  GlobeIcon,
  ProductsIcon,
  TrashIcon,
} from '../../components/icons'
import { buttonLook } from '../../components/styles'
import { cn } from '../../lib/utils'
import { CropIcon, FolderIcon, LinkIcon, SwapIcon } from './icons'
import { formatSize, pathTo, typeName } from './model'
import type { Folder, MediaFile, MediaUse } from './model'

interface FileDetailsProps {
  file: MediaFile
  folders: ReadonlyArray<Folder>
  onAct: (action: string) => void
  onRename: (name: string) => void
  /** Without the picture, where it's shown large already. */
  plain?: boolean
}

export function FileDetails({ file, folders, onAct, onRename, plain = false }: FileDetailsProps) {
  const [name, setName] = useState(file.name)
  const save = () => {
    if (name.trim() && name.trim() !== file.name) onRename(name.trim())
    else setName(file.name)
  }
  const facts = [
    ['Kích thước', `${file.width} × ${file.height} px`],
    ['Dung lượng', `${formatSize(file.size)}, ${typeName(file.type)}`],
    [
      'Tải lên',
      `${new Date(file.createdAt).toLocaleDateString('vi', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${file.createdBy}`,
    ],
  ]
  return (
    <div className="grid content-start gap-5 p-5">
      {!plain && (
        <Button
          aria-label="Xem ảnh lớn"
          onClick={() => onAct('show')}
          className="aspect-4/3 h-auto w-full overflow-hidden border-border bg-muted p-0"
        >
          <img src={file.url} alt="" className="size-full object-contain" />
        </Button>
      )}
      <TextField
        label="Tên ảnh"
        value={name}
        maxLength={200}
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => onAct('crop')}>
          <CropIcon />
          Cắt, xoay
        </Button>
        <Button onClick={() => onAct('replace')}>
          <SwapIcon />
          Thay ảnh
        </Button>
        <Button onClick={() => onAct('copy')}>
          <LinkIcon />
          Liên kết
        </Button>
        <Button onClick={() => onAct('download')}>
          <DownloadIcon />
          Tải xuống
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
        <dt className="self-center text-muted-foreground">Thư mục</dt>
        <dd className="flex min-w-0 justify-end">
          <Button
            variant="ghost"
            size="sm"
            className="flush-r min-w-0"
            onClick={() => onAct('move')}
          >
            <FolderIcon />
            <span className="truncate">
              {file.folderId === null
                ? 'Chưa xếp'
                : pathTo(folders, file.folderId)
                    .map((folder) => folder.name)
                    .join(' / ')}
            </span>
          </Button>
        </dd>
      </dl>
      <section className="grid gap-2 border-t border-divider pt-4 text-sm">
        <h3 className="font-medium">Đang dùng ở</h3>
        {file.uses.length > 0 ? (
          <>
            <UseList uses={file.uses} />
            <p className="text-muted-foreground">Gỡ khỏi những nơi này rồi mới xóa được ảnh.</p>
          </>
        ) : (
          <>
            <p className="text-muted-foreground">Chưa dùng ở đâu.</p>
            <Button variant="danger" className="justify-self-start" onClick={() => onAct('remove')}>
              <TrashIcon />
              Xóa ảnh
            </Button>
          </>
        )}
      </section>
    </div>
  )
}

/** Each place once, with a link to it. */
export function UseList({ uses }: { uses: ReadonlyArray<MediaUse> }) {
  const places = new Map(uses.map((use) => [use.label, use]))
  return (
    <ul className="grid gap-1.5 text-sm">
      {[...places.values()].map(({ kind, label }) => {
        const Icon = kind === 'product' ? ProductsIcon : GlobeIcon
        return (
          <li key={label} className="flex items-start gap-2 text-link">
            <Icon className="mt-0.5 size-4 shrink-0" />
            {label}
          </li>
        )
      })}
    </ul>
  )
}

/** The picture as large as the screen allows, with the details beside it. */
export function FileDialog({
  file,
  files,
  onShow,
  onClose,
  ...details
}: Omit<FileDetailsProps, 'plain'> & {
  files: ReadonlyArray<MediaFile>
  onShow: (id: string) => void
  onClose: () => void
}) {
  const index = files.findIndex(({ id }) => id === file.id)
  const step = (by: number) => {
    const next = files[index + by]
    if (next) onShow(next.id)
  }
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent
        container={document.body}
        onKeyDown={(event) => {
          if (event.target instanceof HTMLInputElement) return
          if (event.key === 'ArrowLeft') step(-1)
          if (event.key === 'ArrowRight') step(1)
        }}
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0"
      >
        <header className="flex items-center gap-3 border-b border-border py-2 pr-2 pl-5">
          <DialogTitle className="min-w-0 flex-1 truncate">{file.name}</DialogTitle>
          {index >= 0 && (
            <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              {index + 1} / {files.length}
            </span>
          )}
          <DialogClose aria-label="Đóng" {...buttonLook({ variant: 'ghost', size: 'sm' })}>
            <CloseIcon />
          </DialogClose>
        </header>
        <div className="grid min-h-0 flex-1 auto-rows-max overflow-y-auto md:auto-rows-auto md:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="relative grid min-h-64 place-items-center bg-muted p-4 md:min-h-[32rem]">
            <img
              src={file.url}
              alt={file.name}
              className="max-h-[min(45dvh,20rem)] max-w-full rounded-sm object-contain md:max-h-[min(70dvh,38rem)]"
            />
            {(['trước', 'sau'] as const).map((side, at) => (
              <Button
                key={side}
                aria-label={`Ảnh ${side}`}
                disabled={!files[index + (at ? 1 : -1)]}
                onClick={() => step(at ? 1 : -1)}
                className={cn('absolute! top-1/2 -mt-4 bg-surface', at ? 'right-3' : 'left-3')}
              >
                {at ? <ChevronRightIcon /> : <ChevronLeftIcon />}
              </Button>
            ))}
          </div>
          <div className="border-border max-md:border-t md:border-l">
            <FileDetails key={file.id} file={file} plain {...details} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
