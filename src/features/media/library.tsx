import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import { MenuContextTrigger } from '@ui-sdk/react/menu'
import { createParts } from '@ui-sdk/react/primitive'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from '@ui-sdk/react/tree'
import type { TreeItemData } from '@ui-sdk/react/tree'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction, SyntheticEvent } from 'react'

import { Button } from '../../components/button'
import { ConfirmDialog } from '../../components/confirm-dialog'
import { TextField } from '../../components/form-fields'
import { FormDialog } from '../../components/form-dialog'
import {
  AlertIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  MoreIcon,
  SortIcon,
} from '../../components/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from '../../components/menu'
import { SearchInput } from '../../components/search-input'
import { buttonLook } from '../../components/styles'
import { toast } from '../../components/toaster'
import { Spinner } from '../../components/ui'
import { cn } from '../../lib/utils'
import { board } from './board'
import { FileDetails, FileDialog, UseList } from './file-details'
import { CropDialog } from './crop-dialog'
import {
  FolderIcon,
  FolderPlusIcon,
  BroomIcon,
  GridIcon,
  ImagesIcon,
  ListIcon,
  ServerIcon,
  SmallGridIcon,
  UploadIcon,
} from './icons'
import { formatSize, pathTo, within } from './model'
import type { Folder, MediaFile, Place, Sort, Storage, Upload } from './model'
import { ReplaceDialog } from './replace-dialog'
import { StorageDialog, storageName } from './storage-dialog'

const parts = createParts(board, {
  root: 'div',
  files: 'div',
  lasso: 'div',
  file: 'div',
  folder: 'span',
})

export interface LibraryData {
  files: ReadonlyArray<MediaFile>
  folders: ReadonlyArray<Folder>
  uploads: ReadonlyArray<Upload>
  storage: Storage
  onStorageChange: (storage: Storage) => void
  upload: (files: Array<File>, folderId: number | null, onUploaded: (id: string) => void) => void
  dismissUploads: () => void
  move: (ids: ReadonlyArray<string>, folderId: number | null) => void
  rename: (id: string, name: string) => void
  remove: (ids: ReadonlyArray<string>) => void
  addFolder: (name: string, parentId: number | null) => number
  renameFolder: (id: number, name: string) => void
  removeFolder: (id: number) => void
  saveCrop: (file: MediaFile, blob: Blob, size: [number, number], replace: boolean) => void
}

type Ask =
  | { kind: 'new-folder'; parentId: number | null }
  | { kind: 'rename-folder'; folder: Folder }
  | { kind: 'remove-folder'; folder: Folder }
  | { kind: 'rename'; file: MediaFile }
  | { kind: 'move'; ids: Array<string> }
  | { kind: 'remove'; ids: Array<string> }
  | { kind: 'show'; id: string }
  | { kind: 'crop'; file: MediaFile }
  | { kind: 'replace'; file: MediaFile }
  | { kind: 'storage' }
  | { kind: 'folders' }

const sorts: Record<Sort, string> = {
  newest: 'Mới nhất',
  oldest: 'Cũ nhất',
  name: 'Tên A-Z',
  size: 'Nặng nhất',
}
const places = { all: 'Tất cả ảnh', loose: 'Chưa xếp thư mục', unused: 'Chưa dùng ở đâu' }

interface LibraryProps {
  data: LibraryData
  selected: Array<string>
  onSelectedChange: Dispatch<SetStateAction<Array<string>>>
  /** In a dialog, to choose files from: pressing a file adds it, and nothing gets moved or deleted. */
  picking?: boolean
  single?: boolean
}

export function Library({
  data,
  selected,
  onSelectedChange,
  picking = false,
  single = false,
}: LibraryProps) {
  const { files, folders, uploads } = data
  const [place, setPlace] = useState<Place>('all')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const [view, setView] = useState('large')
  const [ask, setAsk] = useState<Ask | null>(null)
  const folder = typeof place === 'number' ? folders.find(({ id }) => id === place) : undefined

  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [place, search, sort, view])

  const go = (next: Place) => {
    setPlace(next)
    if (!picking) onSelectedChange([])
  }
  const plain = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase()
  const shown = files
    .filter((file) => {
      if (search) {
        if (!plain(file.name).includes(plain(search))) return false
        if (typeof place === 'number' && !within(folders, place).includes(file.folderId ?? -1))
          return false
      } else if (typeof place === 'number' && file.folderId !== place) return false
      if (place === 'loose' && file.folderId !== null) return false
      return place !== 'unused' || file.uses.length === 0
    })
    .toSorted((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'vi')
        : sort === 'size'
          ? b.size - a.size
          : (sort === 'newest' ? -1 : 1) * a.createdAt.localeCompare(b.createdAt),
    )
  const inside =
    search || typeof place !== 'number' ? [] : folders.filter((one) => one.parentId === place)
  const top = folders.filter((one) => one.parentId === null)
  const chosen = files.filter(({ id }) => selected.includes(id))
  const one = chosen.length === 1 ? chosen[0] : undefined
  const shownFile = ask?.kind === 'show' ? files.find(({ id }) => id === ask.id) : undefined
  const close = () => setAsk(null)
  const openTiles = inside.length > 0 ? inside : place === 'all' && !search ? top : []

  const act = (action: string) => {
    if (action === 'show' && one) setAsk({ kind: 'show', id: one.id })
    if (action === 'crop' && one) setAsk({ kind: 'crop', file: one })
    if (action === 'replace' && one) setAsk({ kind: 'replace', file: one })
    if (action === 'rename' && one) setAsk({ kind: 'rename', file: one })
    if (action === 'move') setAsk({ kind: 'move', ids: selected })
    if (action === 'remove') setAsk({ kind: 'remove', ids: selected })
    if (action === 'copy' && one) copyLink(one)
    if (action === 'download') toast.success('Bản nháp chưa tải xuống thật')
  }

  return (
    <FileInput
      multiple
      accept="image/*"
      value={[]}
      onValueChange={(added) =>
        data.upload(added, typeof place === 'number' ? place : null, (id) => {
          // Whoever uploads while choosing wants that one.
          if (picking) onSelectedChange((ids) => (single ? [id] : [...new Set([...ids, id])]))
        })
      }
      onReject={(rejected) =>
        rejected.forEach(({ file }) => toast.error(`${file.name} không phải là ảnh`))
      }
      className="h-full max-w-none"
    >
      <parts.Root
        value={selected}
        onValueChange={onSelectedChange}
        single={single}
        picking={picking}
        movable={!picking}
        selectedText={(count) => `Đã chọn ${count} ảnh`}
        onOpen={(id) => (picking ? onSelectedChange([id]) : setAsk({ kind: 'show', id }))}
        onMove={(ids, target) => {
          data.move(ids, target === 'loose' ? null : Number(target))
          onSelectedChange([])
        }}
        className="@container/library flex h-full min-h-0"
      >
        <aside className="hidden w-60 shrink-0 flex-col border-r border-border @2xl/library:flex">
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <FolderTree data={data} place={place} onGo={go} onAsk={picking ? undefined : setAsk} />
          </div>
          {!picking && (
            <div className="border-t border-border p-2">
              <Button
                variant="ghost"
                className="h-auto w-full justify-start gap-2.5 px-2 py-1.5 text-left"
                onClick={() => setAsk({ kind: 'storage' })}
              >
                <ServerIcon className="size-4 shrink-0" />
                <span className="grid min-w-0 text-xs font-normal">
                  <span className="truncate">Lưu trên {storageName[data.storage]}</span>
                  <span className="text-muted-foreground">
                    {files.length} ảnh, {formatSize(files.reduce((sum, { size }) => sum + size, 0))}
                  </span>
                </span>
              </Button>
            </div>
          )}
        </aside>

        <div className="@container/files flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <div className="flex min-w-0 items-center">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Thư mục"
                className="flush-l mr-1 @2xl/library:hidden"
                onClick={() => setAsk({ kind: 'folders' })}
              >
                <FolderIcon />
              </Button>
              <Crumbs folders={folders} place={place} onGo={go} />
            </div>
            <div className="flex w-full items-center gap-2 @3xl/files:ml-auto @3xl/files:w-auto">
              <SearchInput
                value={search}
                onSearch={setSearch}
                placeholder={folder ? `Tìm trong ${folder.name}` : 'Tìm theo tên'}
                className="min-w-0 flex-1 @3xl/files:w-48 [&_[data-slot=field-label]]:sr-only"
              />
              <Menu>
                <MenuTrigger aria-label="Sắp xếp">
                  <SortIcon />
                  <span className="hidden @md/files:inline">{sorts[sort]}</span>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuRadioGroup value={sort} onValueChange={(next) => setSort(next as Sort)}>
                    {Object.entries(sorts).map(([value, label]) => (
                      <MenuRadioItem key={value} value={value}>
                        {label}
                        <MenuItemIndicator className="ml-auto" />
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>
              <SegmentedControl
                aria-label="Cách xem"
                value={view}
                onValueChange={(next) => next && setView(next)}
                className="h-control shrink-0 [&_[data-slot=segmented-control-item]]:h-full [&_[data-slot=segmented-control-item]]:px-2"
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="large" aria-label="Ảnh lớn">
                  <GridIcon />
                </SegmentedControlItem>
                <SegmentedControlItem value="small" aria-label="Ảnh nhỏ">
                  <SmallGridIcon />
                </SegmentedControlItem>
                <SegmentedControlItem value="list" aria-label="Danh sách">
                  <ListIcon />
                </SegmentedControlItem>
              </SegmentedControl>
              <FileInputTrigger
                aria-label="Tải ảnh lên"
                {...buttonLook({ variant: picking ? 'secondary' : 'primary' })}
              >
                <UploadIcon />
                <span className="hidden @md/files:inline">Tải ảnh lên</span>
              </FileInputTrigger>
            </div>
          </div>

          {place === 'unused' && !picking && shown.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-muted px-4 py-2 text-sm">
              <p className="mr-auto">
                <span className="font-medium">
                  {shown.length} ảnh, {formatSize(shown.reduce((sum, { size }) => sum + size, 0))}
                </span>{' '}
                không có trong sản phẩm hay trang web nào.
              </p>
              <Button onClick={() => onSelectedChange(shown.map(({ id }) => id))}>
                Chọn tất cả
              </Button>
            </div>
          )}

          <FileInputDropzone
            pasteTarget="document"
            className="group/drop relative flex min-h-0 flex-1 flex-col items-stretch justify-start gap-0 rounded-none border-0 bg-transparent p-0 text-start text-foreground"
          >
            <Menu onAction={act}>
              <MenuContextTrigger
                ref={list}
                className="min-h-0 flex-1 overflow-y-auto"
                disabled={picking}
                onContextMenu={(event) => {
                  const file = (event.target as Element).closest<HTMLElement>('[data-file]')
                  const id = file?.dataset.file
                  if (!id) event.preventDefault()
                  else if (!selected.includes(id)) onSelectedChange([id])
                }}
              >
                {openTiles.length > 0 && (
                  <div
                    className={cn(
                      'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 px-4 pt-4',
                      // The tree has them, except where there is no room for it.
                      place === 'all' && '@2xl/library:hidden',
                    )}
                  >
                    {openTiles.map((one) => (
                      <parts.Folder
                        key={one.id}
                        value={String(one.id)}
                        className="group/tile relative block rounded-md data-over:outline-2 data-over:outline-ring"
                      >
                        <Button
                          onClick={() => go(one.id)}
                          className="h-11 w-full justify-start gap-2.5 border-border bg-surface px-3 font-medium"
                        >
                          <FolderIcon className="size-5 shrink-0 text-link" />
                          <span className="truncate">{one.name}</span>
                          <span className="ml-auto text-xs font-normal text-muted-foreground">
                            {countIn(files, folders, one.id)}
                          </span>
                        </Button>
                      </parts.Folder>
                    ))}
                  </div>
                )}
                {shown.length === 0 && (
                  <div className="grid place-items-center gap-3 px-6 py-20 text-center text-sm">
                    <ImagesIcon className="size-10 text-muted-foreground" />
                    <p className="font-medium">
                      {search
                        ? 'Không có ảnh nào khớp'
                        : place === 'unused'
                          ? 'Ảnh nào cũng đang được dùng'
                          : inside.length > 0
                            ? 'Ảnh nằm trong các thư mục con ở trên'
                            : 'Thư mục này chưa có ảnh'}
                    </p>
                    {!search && place !== 'unused' && (
                      <p className="text-muted-foreground">
                        Kéo ảnh từ máy vào đây, dán bằng Ctrl+V, hoặc bấm Tải ảnh lên.
                      </p>
                    )}
                  </div>
                )}
                <parts.Files
                  aria-label="Ảnh"
                  onKeyDown={(event) => {
                    if (picking || selected.length === 0) return
                    if (event.key === 'Delete') act('remove')
                    if (event.key === 'F2') act('rename')
                  }}
                  className={cn(
                    'relative select-none',
                    shown.length === 0 && 'hidden',
                    'min-h-full p-4 pb-24',
                    view !== 'list' && 'grid content-start',
                    view === 'large' &&
                      'grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-3 gap-y-4 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]',
                    view === 'small' &&
                      'grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-x-2 gap-y-3',
                  )}
                >
                  <parts.Lasso className="pointer-events-none absolute z-10 rounded-xs border border-primary bg-primary/10" />
                  {shown.map((file) =>
                    view === 'list' ? (
                      <Row key={file.id} file={file} folders={folders} picking={picking} />
                    ) : (
                      <Tile key={file.id} file={file} picking={picking} small={view === 'small'} />
                    ),
                  )}
                </parts.Files>
              </MenuContextTrigger>
              <FileMenu many={selected.length > 1} />
            </Menu>

            <div className="pointer-events-none absolute inset-2 z-20 hidden place-items-center rounded-lg border-2 border-dashed border-primary bg-primary-subtle/90 group-data-dragging/drop:grid">
              <p className="flex items-center gap-2 text-base font-medium text-link">
                <UploadIcon className="size-5" />
                Thả để tải vào {folder ? `“${folder.name}”` : 'thư viện'}
              </p>
            </div>

            {!picking && selected.length > 0 && (
              <SelectedBar
                count={selected.length}
                onShow={one && (() => act('show'))}
                className={cn(one && '@[70rem]/library:hidden')}
                onAct={act}
                onClear={() => onSelectedChange([])}
              />
            )}
            {uploads.length > 0 && (
              <Uploads
                uploads={uploads}
                onShow={
                  picking
                    ? undefined
                    : (id) => {
                        onSelectedChange([id])
                        setAsk({ kind: 'show', id })
                      }
                }
                onClose={data.dismissUploads}
              />
            )}
          </FileInputDropzone>
        </div>

        {!picking && (
          <aside className="hidden w-76 shrink-0 overflow-y-auto border-l border-border @[70rem]/library:block">
            {one ? (
              <FileDetails
                key={one.id}
                file={one}
                folders={folders}
                onAct={act}
                onRename={(name) => data.rename(one.id, name)}
              />
            ) : (
              <Several files={chosen} />
            )}
          </aside>
        )}
        {ask?.kind === 'folders' && (
          <Dialog open onOpenChange={close}>
            <DialogBackdrop />
            <DialogContent container={document.body}>
              <DialogTitle>Thư mục</DialogTitle>
              <div className="max-h-[60dvh] overflow-y-auto">
                <FolderTree
                  data={data}
                  place={place}
                  onGo={(next) => {
                    go(next)
                    close()
                  }}
                  onAsk={picking ? undefined : setAsk}
                />
              </div>
            </DialogContent>
          </Dialog>
        )}
      </parts.Root>

      {shownFile && (
        <FileDialog
          file={shownFile}
          folders={folders}
          files={shown}
          onShow={(id) => {
            setAsk({ kind: 'show', id })
            onSelectedChange([id])
          }}
          onAct={(action) => {
            onSelectedChange([shownFile.id])
            if (action === 'crop') setAsk({ kind: 'crop', file: shownFile })
            else if (action === 'replace') setAsk({ kind: 'replace', file: shownFile })
            else if (action === 'move') setAsk({ kind: 'move', ids: [shownFile.id] })
            else if (action === 'remove') setAsk({ kind: 'remove', ids: [shownFile.id] })
            else if (action === 'copy') copyLink(shownFile)
            else toast.success('Bản nháp chưa tải xuống thật')
          }}
          onRename={(name) => data.rename(shownFile.id, name)}
          onClose={close}
        />
      )}
      {ask?.kind === 'storage' && <StorageDialog data={data} onClose={close} />}
      {ask?.kind === 'crop' && (
        <CropDialog
          file={ask.file}
          onSave={(blob, size, replace) => {
            data.saveCrop(ask.file, blob, size, replace)
            close()
          }}
          onClose={close}
        />
      )}
      {ask?.kind === 'replace' && (
        <ReplaceDialog
          file={ask.file}
          onReplace={(blob, size) => {
            data.saveCrop(ask.file, blob, size, true)
            close()
          }}
          onClose={close}
        />
      )}
      {(ask?.kind === 'new-folder' || ask?.kind === 'rename-folder') && (
        <NameDialog
          title={ask.kind === 'new-folder' ? 'Thư mục mới' : 'Đổi tên thư mục'}
          label="Tên thư mục"
          submitLabel={ask.kind === 'new-folder' ? 'Tạo thư mục' : 'Lưu'}
          value={ask.kind === 'new-folder' ? '' : ask.folder.name}
          onSave={(name) => {
            if (ask.kind === 'new-folder') go(data.addFolder(name, ask.parentId))
            else data.renameFolder(ask.folder.id, name)
            close()
          }}
          onClose={close}
        />
      )}
      {ask?.kind === 'rename' && (
        <NameDialog
          title="Đổi tên ảnh"
          label="Tên ảnh"
          submitLabel="Lưu"
          value={ask.file.name}
          onSave={(name) => {
            data.rename(ask.file.id, name)
            close()
          }}
          onClose={close}
        />
      )}
      {ask?.kind === 'move' && (
        <MoveDialog
          count={ask.ids.length}
          folders={folders}
          onMove={(target) => {
            data.move(ask.ids, target)
            onSelectedChange([])
            close()
          }}
          onClose={close}
        />
      )}
      {ask?.kind === 'remove' && (
        <RemoveDialog
          files={files.filter(({ id }) => ask.ids.includes(id))}
          onRemove={(ids) => {
            data.remove(ids)
            onSelectedChange([])
            close()
          }}
          onClose={close}
        />
      )}
      {ask?.kind === 'remove-folder' && (
        <ConfirmDialog
          title={`Xóa thư mục “${ask.folder.name}”?`}
          description="Ảnh và thư mục con bên trong không bị xóa. Chúng chuyển ra thư mục phía trên."
          confirmLabel="Xóa thư mục"
          onConfirm={() => {
            data.removeFolder(ask.folder.id)
            go('all')
            close()
          }}
          onCancel={close}
        />
      )}
    </FileInput>
  )
}

function copyLink(file: MediaFile) {
  navigator.clipboard?.writeText(`https://cuahang.example/images/${file.id}`).then(
    () => toast.success('Đã sao chép liên kết'),
    () => toast.error('Trình duyệt không cho sao chép'),
  )
}

/** With the folders below it, so that a folder of folders doesn't look empty. */
function countIn(
  files: ReadonlyArray<MediaFile>,
  folders: ReadonlyArray<Folder>,
  id: number | null,
) {
  const ids: Array<number | null> = id === null ? [null] : within(folders, id)
  return files.filter(({ folderId }) => ids.includes(folderId)).length
}

const treeOf = (folders: ReadonlyArray<Folder>, parentId: number | null): Array<TreeItemData> =>
  folders
    .filter((folder) => folder.parentId === parentId)
    .toSorted((a, b) => a.name.localeCompare(b.name, 'vi'))
    .map(({ id, name }) => {
      const children = treeOf(folders, id)
      return {
        value: String(id),
        label: name,
        children: children.length > 0 ? children : undefined,
      }
    })

const labelLook =
  'group/row relative gap-0! p-0! pointer-coarse:h-touch! data-selected:text-foreground'
const dropLook =
  'flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pr-1 pl-[calc(0.5rem+(var(--tree-level)-1)*1rem)] data-over:bg-primary data-over:text-primary-foreground data-over:**:text-primary-foreground'

function FolderTree({
  data: { files, folders },
  place,
  onGo,
  onAsk,
}: {
  data: LibraryData
  place: Place
  onGo: (place: Place) => void
  onAsk?: (ask: Ask) => void
}) {
  const [expanded, setExpanded] = useState(() =>
    folders.filter((one) => one.parentId === null).map(({ id }) => String(id)),
  )
  const items = treeOf(folders, null)
  const count = (of: number | null) => countIn(files, folders, of)

  const branch = (list: Array<TreeItemData>): ReactNode =>
    list.map((item) => {
      const folder = folders.find(({ id }) => String(id) === item.value)!
      return (
        <TreeItem key={item.value} value={item.value}>
          <TreeItemLabel className={labelLook}>
            <parts.Folder value={item.value} className={dropLook}>
              {item.children ? (
                <TreeItemIndicator className="-mx-0.5 rotate-0! data-expanded:rotate-90!">
                  <ChevronRightIcon className="size-3.5" />
                </TreeItemIndicator>
              ) : (
                <span className="w-2.5 shrink-0" />
              )}
              <FolderIcon className="size-4 shrink-0 text-link" />
              <span className="truncate">{item.label}</span>
              <span
                className={cn(
                  'ml-auto pr-1 text-xs font-normal text-muted-foreground tabular-nums',
                  onAsk && 'group-hover/row:invisible group-has-data-open/row:invisible',
                )}
              >
                {count(folder.id)}
              </span>
            </parts.Folder>
            {onAsk && (
              <Menu>
                <MenuTrigger
                  variant="ghost"
                  size="sm"
                  tabIndex={-1}
                  aria-label={`Thao tác với ${folder.name}`}
                  onClick={(event) => event.stopPropagation()}
                  className="absolute! right-0.5 h-6! w-6! opacity-0 group-hover/row:opacity-100 data-open:opacity-100"
                >
                  <MoreIcon />
                </MenuTrigger>
                <MenuContent container={document.body}>
                  <MenuItem
                    value="add"
                    onSelect={() => onAsk({ kind: 'new-folder', parentId: folder.id })}
                  >
                    Thêm thư mục con
                  </MenuItem>
                  <MenuItem
                    value="rename"
                    onSelect={() => onAsk({ kind: 'rename-folder', folder })}
                  >
                    Đổi tên
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    value="remove"
                    destructive
                    onSelect={() => onAsk({ kind: 'remove-folder', folder })}
                  >
                    Xóa thư mục
                  </MenuItem>
                </MenuContent>
              </Menu>
            )}
          </TreeItemLabel>
          {item.children && <TreeGroup>{branch(item.children)}</TreeGroup>}
        </TreeItem>
      )
    })

  return (
    <Tree
      aria-label="Thư mục"
      className="max-w-none"
      value={String(place)}
      onValueChange={(next) => {
        if (next) onGo(next in places ? (next as Place) : Number(next))
      }}
      expandOnPress={false}
      expanded={expanded}
      onExpandedChange={setExpanded}
    >
      <TreeItem value="all">
        <TreeItemLabel className={labelLook}>
          <span className={dropLook}>
            <ImagesIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{places.all}</span>
            <span className="ml-auto pr-1 text-xs font-normal text-muted-foreground tabular-nums">
              {files.length}
            </span>
          </span>
        </TreeItemLabel>
      </TreeItem>
      <TreeItem value="loose">
        <TreeItemLabel className={labelLook}>
          <parts.Folder value="loose" className={dropLook}>
            <span className="grid size-4 shrink-0 place-items-center">
              <span className="size-2.5 rounded-xs border border-dashed border-input" />
            </span>
            <span className="truncate">{places.loose}</span>
            <span className="ml-auto pr-1 text-xs font-normal text-muted-foreground tabular-nums">
              {count(null)}
            </span>
          </parts.Folder>
        </TreeItemLabel>
      </TreeItem>
      <TreeItem value="unused">
        <TreeItemLabel className={labelLook}>
          <span className={dropLook}>
            <BroomIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{places.unused}</span>
            <span className="ml-auto pr-1 text-xs font-normal text-muted-foreground tabular-nums">
              {files.filter(({ uses }) => uses.length === 0).length}
            </span>
          </span>
        </TreeItemLabel>
      </TreeItem>
      <div role="presentation" className="flex items-center justify-between pt-4 pb-1 pl-2">
        <span className="text-xs font-medium text-muted-foreground">Thư mục</span>
        {onAsk && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Thư mục mới"
            onClick={() =>
              onAsk({ kind: 'new-folder', parentId: typeof place === 'number' ? place : null })
            }
          >
            <FolderPlusIcon />
          </Button>
        )}
      </div>
      {branch(items)}
    </Tree>
  )
}

function Crumbs({
  folders,
  place,
  onGo,
}: {
  folders: ReadonlyArray<Folder>
  place: Place
  onGo: (place: Place) => void
}) {
  const path = typeof place === 'number' ? pathTo(folders, place) : []
  return (
    <nav aria-label="Đường dẫn" className="flex min-w-0 items-center text-sm">
      <Button
        variant="ghost"
        size="sm"
        className={cn('flush-l', path.length === 0 && 'font-semibold')}
        onClick={() => onGo(typeof place === 'number' ? 'all' : place)}
      >
        {places[typeof place === 'number' ? 'all' : place]}
      </Button>
      {path.map((folder, index) => (
        <span key={folder.id} className="flex min-w-0 items-center">
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <Button
            variant="ghost"
            size="sm"
            aria-current={index === path.length - 1 ? 'page' : undefined}
            className={cn('min-w-0', index === path.length - 1 && 'font-semibold')}
            onClick={() => onGo(folder.id)}
          >
            <span className="truncate">{folder.name}</span>
          </Button>
        </span>
      ))}
    </nav>
  )
}

/** The box in the corner. It selects without letting go of the others. */
const Mark = ({ className }: { className?: string }) => (
  <span
    data-mark
    aria-hidden="true"
    className={cn('grid size-8 place-items-center pointer-coarse:size-11', className)}
  >
    <span className="grid size-5 place-items-center rounded-sm border border-input bg-surface text-transparent group-data-lassoed/file:border-primary group-data-selected/file:border-primary group-data-selected/file:bg-primary group-data-selected/file:text-primary-foreground">
      <CheckIcon className="size-3.5" />
    </span>
  </span>
)

const ignore = (event: SyntheticEvent) => event.stopPropagation()

/** The menu of a right click, for whoever wouldn't think of one. Keyboards have the menu key. */
const More = ({ className }: { className?: string }) => (
  <Button
    variant="ghost"
    size="sm"
    tabIndex={-1}
    aria-hidden="true"
    onPointerDown={ignore}
    onDoubleClick={ignore}
    onClick={(event) => {
      event.stopPropagation()
      const { left, bottom } = event.currentTarget.getBoundingClientRect()
      event.currentTarget.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: left,
          clientY: bottom + 4,
        }),
      )
    }}
    className={cn(
      'h-7! w-7! border-border bg-surface p-0! opacity-0 group-hover/file:opacity-100 pointer-coarse:hidden',
      className,
    )}
  >
    <MoreIcon />
  </Button>
)

/** The copy that follows the pointer is small, so that the folders below it can be seen. */
const pictureLook =
  'relative block data-drag-preview:size-16! data-drag-preview:rounded-md data-drag-preview:shadow-lg data-drag-count:after:absolute data-drag-count:after:-top-2 data-drag-count:after:-right-2 data-drag-count:after:grid data-drag-count:after:h-5 data-drag-count:after:min-w-5 data-drag-count:after:place-items-center data-drag-count:after:rounded-full data-drag-count:after:bg-primary data-drag-count:after:px-1.5 data-drag-count:after:text-xs data-drag-count:after:font-semibold data-drag-count:after:text-primary-foreground data-drag-count:after:content-[attr(data-drag-count)]'

const fileLook =
  'group/file outline-none data-carried:opacity-40 [&:focus-visible_[data-frame]]:outline-2 [&:focus-visible_[data-frame]]:outline-offset-2'

function Tile({ file, picking, small }: { file: MediaFile; picking: boolean; small: boolean }) {
  return (
    <parts.File
      value={file.id}
      data-file={file.id}
      aria-label={file.name}
      className={cn(fileLook, 'grid min-w-0 content-start gap-1.5')}
    >
      <span
        data-frame
        className="relative block rounded-md outline-ring transition-shadow group-data-lassoed/file:ring-2 group-data-lassoed/file:ring-primary group-data-selected/file:ring-2 group-data-selected/file:ring-primary"
      >
        <span data-picture className={cn(pictureLook, 'rounded-md')}>
          <img
            src={file.url}
            alt=""
            loading="lazy"
            draggable={false}
            className="aspect-square w-full rounded-md border border-border bg-muted object-contain"
          />
        </span>
        <Mark
          className={cn(
            'absolute top-0 left-0',
            !picking &&
              'opacity-0 group-hover/file:opacity-100 group-data-selecting/file:opacity-100 pointer-coarse:opacity-100',
          )}
        />
        {!picking && <More className="absolute! top-1 right-1" />}
      </span>
      <span className="min-w-0 px-0.5">
        <span className={cn('block truncate', small ? 'text-xs' : 'text-sm')} title={file.name}>
          {file.name}
        </span>
        {!small && (
          <span className="block truncate text-xs text-muted-foreground tabular-nums">
            {file.width} × {file.height}
            {file.uses.length > 0 ? ' · Đang dùng' : ''}
          </span>
        )}
      </span>
    </parts.File>
  )
}

function Row({
  file,
  folders,
  picking,
}: {
  file: MediaFile
  folders: ReadonlyArray<Folder>
  picking: boolean
}) {
  const folder = folders.find(({ id }) => id === file.folderId)
  return (
    <parts.File
      value={file.id}
      data-file={file.id}
      aria-label={file.name}
      className={cn(
        fileLook,
        'grid grid-cols-[2rem_2.75rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 border-b border-divider py-1.5 text-sm hover:bg-muted data-lassoed:bg-primary-subtle data-selected:bg-primary-subtle @2xl/files:grid-cols-[2rem_2.75rem_minmax(0,2fr)_minmax(0,1fr)_7rem_5rem_6rem_2rem]',
      )}
    >
      <Mark />
      <span data-picture data-frame className={cn(pictureLook, 'size-10 rounded-sm outline-ring')}>
        <img
          src={file.url}
          alt=""
          loading="lazy"
          draggable={false}
          className="size-full rounded-sm border border-border bg-muted object-contain"
        />
      </span>
      <span className="truncate pl-1 font-medium">{file.name}</span>
      <span className="hidden truncate text-muted-foreground @2xl/files:block">
        {folder?.name ?? '–'}
      </span>
      <span className="hidden text-right text-muted-foreground tabular-nums @2xl/files:block">
        {file.width} × {file.height}
      </span>
      <span className="text-right text-muted-foreground tabular-nums">{formatSize(file.size)}</span>
      <span className="hidden pr-2 text-right text-muted-foreground @2xl/files:block">
        {file.uses.length > 0 ? 'Đang dùng' : 'Chưa dùng'}
      </span>
      {!picking && <More className="border-transparent bg-transparent" />}
    </parts.File>
  )
}

function FileMenu({ many }: { many: boolean }) {
  return (
    <MenuContent container={document.body} className="whitespace-nowrap">
      {!many && (
        <>
          <MenuItem value="show">Xem ảnh lớn</MenuItem>
          <MenuItem value="crop">Cắt, xoay, lật…</MenuItem>
          <MenuItem value="replace">Thay bằng ảnh khác…</MenuItem>
          <MenuItem value="rename" shortcut="F2">
            Đổi tên
          </MenuItem>
          <MenuItem value="copy">Sao chép liên kết</MenuItem>
        </>
      )}
      <MenuItem value="move">Chuyển vào thư mục…</MenuItem>
      <MenuItem value="download">Tải xuống</MenuItem>
      <MenuSeparator />
      <MenuItem value="remove" destructive shortcut="Delete">
        Xóa
      </MenuItem>
    </MenuContent>
  )
}

function SelectedBar({
  count,
  className,
  onShow,
  onAct,
  onClear,
}: {
  count: number
  onShow?: () => void
  className?: string
  onAct: (action: string) => void
  onClear: () => void
}) {
  return (
    <div
      role="group"
      aria-label="Ảnh đã chọn"
      className={cn(
        'absolute inset-x-3 bottom-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-lg border border-border-strong bg-surface p-2 pl-4 shadow-lg',
        className,
      )}
    >
      <p role="status" className="mr-2 text-sm font-medium whitespace-nowrap">
        Đã chọn {count} ảnh
      </p>
      {onShow && (
        <Button onClick={onShow} className="@max-sm/files:hidden">
          Chi tiết
        </Button>
      )}
      <Button onClick={() => onAct('move')}>
        <FolderIcon />
        <span className="@max-lg/files:sr-only">Chuyển thư mục</span>
      </Button>
      <Button onClick={() => onAct('download')} aria-label="Tải xuống">
        <DownloadIcon />
      </Button>
      <Button variant="danger" onClick={() => onAct('remove')}>
        Xóa
      </Button>
      <Button variant="ghost" aria-label="Bỏ chọn" onClick={onClear}>
        <CloseIcon />
      </Button>
    </div>
  )
}

function Several({ files }: { files: ReadonlyArray<MediaFile> }) {
  if (files.length === 0)
    return (
      <div className="grid gap-3 p-5 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Chọn một ảnh để xem chi tiết</p>
        <ul className="grid gap-2">
          <li>Kéo một khung quanh nhiều ảnh để chọn cùng lúc.</li>
          <li>Kéo ảnh vào thư mục bên trái để xếp.</li>
          <li>Bấm ⋯ trên ảnh, hoặc chuột phải, để cắt, thay, đổi tên hay xóa.</li>
          <li>Kéo ảnh từ máy vào, hoặc dán bằng Ctrl+V.</li>
        </ul>
      </div>
    )
  return (
    <div className="grid gap-4 p-5">
      <div className="grid grid-cols-3 gap-2">
        {files.slice(0, 9).map((file) => (
          <img
            key={file.id}
            src={file.url}
            alt=""
            className="aspect-square w-full rounded-sm border border-border bg-muted object-contain"
          />
        ))}
      </div>
      <p className="text-sm">
        <span className="font-medium">{files.length} ảnh</span>
        <span className="text-muted-foreground">
          , {formatSize(files.reduce((sum, { size }) => sum + size, 0))}
        </span>
      </p>
    </div>
  )
}

function Uploads({
  uploads,
  onShow,
  onClose,
}: {
  uploads: ReadonlyArray<Upload>
  onShow?: (id: string) => void
  onClose: () => void
}) {
  const left = uploads.filter(({ progress, error }) => progress < 100 && !error).length
  return (
    <section
      aria-label="Ảnh đang tải lên"
      className="absolute right-3 bottom-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-lg border border-border-strong bg-surface shadow-lg"
    >
      <div className="flex items-center justify-between py-1.5 pr-1.5 pl-3">
        <p role="status" className="text-sm font-medium">
          {left > 0 ? `Đang tải lên ${left} ảnh` : 'Đã tải lên xong'}
        </p>
        <Button variant="ghost" size="sm" aria-label="Đóng" onClick={onClose}>
          <CloseIcon />
        </Button>
      </div>
      <ul className="max-h-48 overflow-y-auto border-t border-divider px-3 py-1">
        {uploads.map(({ key, name, progress, error, existingId }) => (
          <li key={key} className="grid gap-1 py-1.5 text-sm">
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {error ? (
                <AlertIcon className="size-4 text-danger" />
              ) : progress >= 100 ? (
                <CheckIcon className="size-4 text-success" />
              ) : (
                <Spinner className="size-3.5 text-muted-foreground" />
              )}
            </span>
            {error && <span className="text-xs text-danger">{error}</span>}
            {existingId && (
              <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                Đã có trong thư viện, không tải lại
                {onShow && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="flush-r h-6!"
                    onClick={() => onShow(existingId)}
                  >
                    Xem
                  </Button>
                )}
              </span>
            )}
            {progress < 100 && !error && (
              <span className="h-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${progress}%` }}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function NameDialog({
  title,
  label,
  submitLabel,
  value,
  onSave,
  onClose,
}: {
  title: string
  label: string
  submitLabel: string
  value: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(value)
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      pending={false}
      error={null}
      disabled={!name.trim()}
      onSubmit={() => onSave(name.trim())}
      onClose={onClose}
    >
      <TextField
        label={label}
        value={name}
        maxLength={200}
        autoComplete="off"
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
      />
    </FormDialog>
  )
}

function MoveDialog({
  count,
  folders,
  onMove,
  onClose,
}: {
  count: number
  folders: ReadonlyArray<Folder>
  onMove: (folderId: number | null) => void
  onClose: () => void
}) {
  const [target, setTarget] = useState<string>()
  const branch = (list: Array<TreeItemData>): ReactNode =>
    list.map((item) => (
      <TreeItem key={item.value} value={item.value}>
        <TreeItemLabel className={labelLook}>
          <span className={dropLook}>
            <FolderIcon className="size-4 shrink-0 text-link" />
            <span className="truncate">{item.label}</span>
          </span>
        </TreeItemLabel>
        {item.children && <TreeGroup>{branch(item.children)}</TreeGroup>}
      </TreeItem>
    ))
  return (
    <FormDialog
      title={`Chuyển ${count} ảnh vào thư mục`}
      submitLabel="Chuyển"
      pending={false}
      error={null}
      disabled={target === undefined}
      onSubmit={() => onMove(target === 'loose' ? null : Number(target))}
      onClose={onClose}
    >
      <div className="max-h-72 overflow-y-auto rounded-md border border-border p-2">
        <Tree
          aria-label="Thư mục"
          className="max-w-none"
          defaultExpanded={folders.map(({ id }) => String(id))}
          expandOnPress={false}
          value={target ?? null}
          onValueChange={(next) => setTarget(next ?? undefined)}
        >
          {branch(treeOf(folders, null))}
          <TreeItem value="loose">
            <TreeItemLabel className={labelLook}>
              <span className={dropLook}>
                <ImagesIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">Không xếp vào thư mục nào</span>
              </span>
            </TreeItemLabel>
          </TreeItem>
        </Tree>
      </div>
    </FormDialog>
  )
}

/** What a product or the website shows stays: taking it away there comes first. */
function RemoveDialog({
  files,
  onRemove,
  onClose,
}: {
  files: ReadonlyArray<MediaFile>
  onRemove: (ids: Array<string>) => void
  onClose: () => void
}) {
  const free = files.filter(({ uses }) => uses.length === 0)
  const used = files.length - free.length
  if (free.length === 0)
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogBackdrop />
        <DialogContent container={document.body}>
          <DialogTitle>
            {files.length === 1 ? 'Ảnh này đang được dùng' : 'Các ảnh này đang được dùng'}
          </DialogTitle>
          <DialogDescription>Gỡ ảnh khỏi những nơi sau rồi mới xóa được:</DialogDescription>
          <UseList uses={files.flatMap(({ uses }) => uses)} />
          <div className="flex justify-end">
            <DialogClose>Đóng</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    )
  return (
    <ConfirmDialog
      title={`Xóa ${free.length} ảnh?`}
      description={
        used > 0
          ? `Không lấy lại được. ${used} ảnh đang dùng ở sản phẩm hoặc trang web sẽ được giữ lại.`
          : 'Không lấy lại được. Những ảnh này không dùng ở đâu.'
      }
      confirmLabel={`Xóa ${free.length} ảnh`}
      onConfirm={() => onRemove(free.map(({ id }) => id))}
      onCancel={onClose}
    />
  )
}
