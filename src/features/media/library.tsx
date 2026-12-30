import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

import { Button } from '../../components/button'
import { CloseIcon, DownloadIcon, ImagesIcon, SortIcon } from '../../components/icons'
import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../../components/menu'
import { SearchInput } from '../../components/search-input'
import { buttonLook } from '../../components/styles'
import { toast } from '../../components/toaster'
import { BusyLabel } from '../../components/ui'
import { useCan } from '../../lib/auth/auth'
import { download } from '../../lib/download'
import { counted, formatCount } from '../../lib/format'
import { m } from '../../lib/text'
import { useLatest } from '../../lib/use-latest'
import { cn, errorMessage } from '../../lib/utils'
import { imageUrl } from '../products/model'
import { copyLink } from './actions'
import type { Action } from './actions'
import {
  allImagesQuery,
  foldersQuery,
  imageQuery,
  imagesQuery,
  isGone,
  MAX_CHOSEN,
  moveImages,
  PAGE,
} from './api'
import { CropDialog } from './crop-dialog'
import { DownloadImages, FolderDialog, MoveImages, RemoveImages, RenameImage } from './dialogs'
import { FileDetails, FileDialog } from './file-details'
import { Crumbs, FolderTree } from './folder-tree'
import type { FolderAsk } from './folder-tree'
import { FolderIcon, GridIcon, ListIcon, SmallGridIcon, UploadIcon } from './icons'
import { looks, rememberedLook, rememberLook } from './look'
import type { Look } from './look'
import { countIn, formatSize, nameOf, sorts } from './model'
import type { Chosen, Folder, Folders, LibraryView, MediaImage, Place, Sort } from './model'
import { parts } from './parts'
import { ReplaceDialog } from './replace-dialog'
import { StorageButton, StorageDialog } from './storage-dialog'
import { ImageRow } from './tiles'
import { UploadTray } from './upload-tray'
import { addUploads, withUploaded } from './uploads'
import { PADDING, useRows, useShownPages, useShownRows } from './use-rows'
import type { Rows } from './use-rows'
import { MAX_ZIP, readImage } from './zip'

/** Who may change the library. Products and the website share it. */
export const editsMedia = ['products.edit', 'settings.edit'] as const

type Ask =
  | FolderAsk
  | { kind: 'crop' | 'replace' | 'rename'; image: MediaImage }
  | { kind: 'move'; ids: ReadonlyArray<string> }
  | { kind: 'remove' | 'download'; images: ReadonlyArray<Chosen> }
  | { kind: 'storage' | 'folders' }

const sortLabels: Record<Sort, string> = {
  newest: m.media_newest(),
  oldest: m.media_oldest(),
  name: m.media_by_name(),
  size: m.media_largest(),
}
const lookLabels: Record<Look, [label: string, icon: ReactNode]> = {
  large: [m.media_large_images(), <GridIcon key="large" />],
  small: [m.media_small_images(), <SmallGridIcon key="small" />],
  list: [m.media_as_list(), <ListIcon key="list" />],
}

/** Stands for the image at this place, in a list of keys, until its page is loaded. */
const unloaded = (index: number) => `#${index}`
const indexIn = (key: string) => (key.startsWith('#') ? Number(key.slice(1)) : undefined)

const sameView = (a: LibraryView, b: LibraryView) =>
  a.place === b.place && a.q === b.q && a.sort === b.sort

interface LibraryProps {
  view: LibraryView
  onViewChange: (view: LibraryView) => void
  selected: ReadonlyArray<string>
  onSelectedChange: (
    change: ReadonlyArray<string> | ((selected: ReadonlyArray<string>) => ReadonlyArray<string>),
  ) => void
  /** The image that is shown large, and undefined for none. Without `onOpenChange`, none can be. */
  open?: string
  onOpenChange?: (id: string | undefined, step?: boolean) => void
  /** In a dialog, to choose images from: a press adds one, and nothing gets moved or deleted. */
  picking?: boolean
  single?: boolean
}

/** The images with their folders, to look after them or to choose some. */
export function Library(props: LibraryProps) {
  const { view: wanted, picking = false } = props
  const client = useQueryClient()
  const folders = useQuery(foldersQuery)
  const next = useQuery(imagesQuery(wanted, 1))
  // What was on screen stays until there's something to take its place.
  const [view, setView] = useState(wanted)
  const waiting = !sameView(view, wanted)
  if (next.data && waiting) setView(wanted)
  const error = folders.error ?? next.error
  const ready = next.data !== undefined || (waiting && !next.error)
  const lost =
    folders.isSuccess &&
    !folders.isFetching &&
    typeof wanted.place === 'number' &&
    !folders.data.folders.some(({ id }) => id === wanted.place)
  const leave = useEffectEvent(() => {
    toast.error(m.media_folder_is_gone())
    props.onViewChange({ ...wanted, place: 'all' })
  })
  useEffect(() => {
    if (lost) leave()
  }, [lost])
  if (folders.data && ready)
    return (
      <Loaded {...props} folders={folders.data} view={view} wanted={wanted} waiting={waiting} />
    )
  return (
    <div className="grid h-full place-items-center p-6 text-center text-sm" aria-busy={!error}>
      {error && (
        <div role="alert" className="grid justify-items-center gap-3">
          <p className="text-danger">{errorMessage(error)}</p>
          <Button
            onClick={() => {
              void client.resetQueries(foldersQuery)
              void client.resetQueries(imagesQuery(wanted, 1))
            }}
          >
            {m.try_again()}
          </Button>
          {picking || wanted.place === 'all' || (
            <Button
              variant="ghost"
              onClick={() => props.onViewChange({ ...wanted, place: 'all', q: '' })}
            >
              {m.media_all()}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function Loaded({
  folders: data,
  view,
  wanted,
  waiting,
  onViewChange,
  selected,
  onSelectedChange,
  open,
  onOpenChange,
  picking = false,
  single = false,
}: LibraryProps & { folders: Folders; wanted: LibraryView; waiting: boolean }) {
  const client = useQueryClient()
  const canEdit = useCan(editsMedia)
  const { folders } = data
  const folder = folders.find(({ id }) => id === view.place)
  const [look, setLook] = useState<Look>(rememberedLook)
  const [ask, setAsk] = useState<Ask | null>(null)
  const close = () => setAsk(null)
  const move = useMutation(moveImages())
  const [choosing, setChoosing] = useState(false)

  const { data: first } = useQuery(imagesQuery(view, 1))
  const total = first?.total ?? 0
  const list = useRows(look, total)
  const { columns, scroller } = list
  const loads = useQueries({
    queries: useShownPages(list, total, PAGE).map((page) => imagesQuery(view, page)),
  })
  const pages = new Map(
    loads.flatMap(({ data: page }) => (page ? [[page.page, page.items] as const] : [])),
  )
  const failed = loads.filter(({ data: page, isError }) => isError && !page)

  /** What is known about the images that were on screen, or chosen without that. */
  const [known] = useState(() => new Map<string, Chosen & Partial<MediaImage>>())
  useLayoutEffect(() => {
    for (const items of pages.values()) for (const image of items) known.set(image.id, image)
  })
  const chosen = selected.flatMap((id) => known.get(id) ?? [])
  const shownId = open ?? (selected.length === 1 ? selected[0] : undefined)
  const shown = [...pages.values()].flat().find(({ id }) => id === shownId)
  const detail = useQuery({ ...imageQuery(shownId ?? ''), enabled: shownId !== undefined })
  const one = shown ?? (detail.data?.id === shownId ? detail.data : undefined)
  const gone = isGone(detail.error)
  const letGo = useEffectEvent(() => {
    toast.error(m.media_image_is_gone())
    onSelectedChange([])
    if (open !== undefined) onOpenChange?.(undefined, true)
  })
  useEffect(() => {
    // Someone else deleted it, or a link leads to one from before.
    if (gone) letGo()
  }, [gone])

  useLayoutEffect(() => {
    scroller.current?.scrollTo(0, 0)
  }, [scroller, view, look])

  /** Every key in the order of the list, as far as it's loaded. */
  const order = () => {
    const keys = Array.from({ length: total }, (_, index) => unloaded(index))
    for (const [key, page] of client.getQueriesData<{ items: Array<MediaImage> }>({
      queryKey: imagesQuery(view, 1).queryKey.slice(0, -1),
    }))
      page?.items.forEach((image, index) => {
        const place = (Number(key.at(-1)) - 1) * PAGE + index
        if (place < total) keys[place] = image.id
      })
    return keys
  }
  const everything = async () => {
    const all = await client.query({ ...allImagesQuery(view), staleTime: 5000 })
    for (const image of all) if (!known.has(image.id)) known.set(image.id, image)
    return all
  }
  /** Asks the API for the ones that a range goes over without them being loaded. */
  const choose = (keys: ReadonlyArray<string>) => {
    if (keys.every((key) => indexIn(key) === undefined)) return onSelectedChange(limit(keys))
    setChoosing(true)
    everything()
      .then(
        (all) =>
          onSelectedChange(
            limit(
              keys.flatMap((key) => {
                const index = indexIn(key)
                return index === undefined ? key : (all[index]?.id ?? [])
              }),
            ),
          ),
        (cause: unknown) => toast.error(errorMessage(cause)),
      )
      .finally(() => setChoosing(false))
  }
  const chooseAll = () => choose(order().slice(0, MAX_CHOSEN + 1))

  // Where the keyboard goes once the page there is loaded.
  const heading = useRef<number>(undefined)
  const reveal = (key: string) => {
    const index = indexIn(key) ?? order().indexOf(key)
    if (index < 0) return
    if (indexIn(key) !== undefined) heading.current = index
    list.setFocused(index)
    list.virtual.scrollToIndex(Math.floor(index / columns))
  }
  useEffect(() => {
    if (heading.current === undefined) return
    const file = scroller.current?.querySelector<HTMLElement>(`[data-index="${heading.current}"]`)
    if (!file) return
    heading.current = undefined
    file.focus()
  })

  const go = (place: Place) => {
    onViewChange({ ...wanted, place, q: '' })
    if (!picking) onSelectedChange([])
  }
  const act = (action: Action) => {
    if (action === 'show' && one) return onOpenChange?.(one.id)
    if (action === 'copy' && one) return void copyLink(one.id)
    if (action === 'download' && one)
      return void readImage(one).then(
        ({ file, name }) => download(file, name),
        (cause: unknown) => toast.error(errorMessage(cause)),
      )
    if (action === 'download') {
      if (chosen.reduce((sum, { size }) => sum + size, 0) > MAX_ZIP)
        return toast.error(m.media_zip_too_large())
      return setAsk({ kind: 'download', images: chosen })
    }
    if (!canEdit) return
    if (action === 'move') return setAsk({ kind: 'move', ids: one ? [one.id] : selected })
    if (action === 'remove') return setAsk({ kind: 'remove', images: one ? [one] : chosen })
    if (one && (action === 'crop' || action === 'replace' || action === 'rename'))
      setAsk({ kind: action, image: one })
  }
  /** An image got another ID, or there is a new one. */
  const follow = (id: string) => {
    onSelectedChange([id])
    if (open !== undefined) onOpenChange?.(id)
    close()
  }
  const afterwards = () => {
    onSelectedChange([])
    if (open !== undefined) onOpenChange?.(undefined)
  }

  const openPosition = open === undefined ? -1 : order().indexOf(open)
  const step = async (to: number) => {
    try {
      const page = await client.query({
        ...imagesQuery(view, Math.floor(to / PAGE) + 1),
        staleTime: 30_000,
      })
      const id = page.items[to % PAGE]?.id
      if (!id) return
      onSelectedChange([id])
      onOpenChange?.(id, true)
      list.virtual.scrollToIndex(Math.floor(to / columns))
    } catch (cause) {
      toast.error(errorMessage(cause))
    }
  }

  const inside = view.q
    ? []
    : folders.filter(({ parentId }) => parentId === (view.place === 'all' ? null : view.place))
  // Hundreds of folders would be too much to render again for each image that's selected.
  const stable = useLatest({ go })
  const tree = (onGo: (place: Place) => void) => (
    <FolderTree
      data={data}
      place={wanted.place}
      onGo={onGo}
      onAsk={canEdit && !picking ? setAsk : undefined}
    />
  )
  const managing = canEdit && !picking

  return (
    <FileInput
      multiple
      accept="image/*"
      value={[]}
      disabled={!canEdit}
      onValueChange={(files, details) => {
        details.cancel()
        addUploads(client, files, {
          folderId: folder?.id ?? null,
          // Whoever uploads while choosing wants that one.
          onUploaded: picking
            ? (image) => {
                known.set(image.id, image)
                onSelectedChange((ids) => (single ? [image.id] : withUploaded(ids, image.id)))
              }
            : undefined,
        })
      }}
      onReject={(rejected) => {
        if (rejected.length > 3)
          toast.error(m.media_not_images({ count: counted(rejected.length) }))
        else
          for (const { file } of rejected) toast.error(m.products_isnt_image({ name: file.name }))
      }}
      className="h-full max-w-none"
    >
      <parts.Root
        aria-label={m.media_library()}
        value={[...selected]}
        onValueChange={choose}
        order={order}
        items={() =>
          [...pages.values()].flat().map((image) => ({ value: image.id, label: nameOf(image) }))
        }
        columns={columns}
        rows={list.perPage}
        onReveal={reveal}
        onSelectAll={chooseAll}
        single={single}
        picking={picking}
        movable={managing}
        selectedText={(count) => m.media_selected({ count: counted(count) })}
        onOpen={(id) => (picking ? onSelectedChange([id]) : onOpenChange?.(id))}
        onMove={(ids, target) =>
          move.mutate(
            { ids, folderId: target === 'loose' ? null : Number(target) },
            {
              onSuccess: ({ count }) => {
                onSelectedChange([])
                toast.success(m.media_moved({ count: counted(count) }))
              },
              onError: (error) => toast.error(errorMessage(error)),
            },
          )
        }
        className="@container/library flex h-full min-h-0"
      >
        <aside className="hidden w-60 shrink-0 flex-col border-r border-border @2xl/library:flex">
          <div className="min-h-0 flex-1 overflow-y-auto p-3">{tree(stable.go)}</div>
          {managing && (
            <div className="border-t border-border p-2">
              <StorageButton data={data} onClick={() => setAsk({ kind: 'storage' })} />
            </div>
          )}
        </aside>

        <div className="@container/files flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <div className="flex min-w-0 items-center">
              <Button
                variant="ghost"
                size="sm"
                aria-label={m.media_folders()}
                className="flush-l mr-1 @2xl/library:hidden"
                onClick={() => setAsk({ kind: 'folders' })}
              >
                <FolderIcon />
              </Button>
              <Crumbs
                folders={folders}
                place={folder || typeof wanted.place !== 'number' ? wanted.place : 'all'}
                onGo={go}
                onAsk={managing ? setAsk : undefined}
              />
            </div>
            <div className="flex w-full items-center gap-2 @3xl/files:ml-auto @3xl/files:w-auto">
              <SearchInput
                value={wanted.q}
                onSearch={(q) => onViewChange({ ...wanted, q })}
                placeholder={
                  folder ? m.media_search_in({ name: folder.name }) : m.media_search_by_name()
                }
                className="min-w-0 flex-1 @3xl/files:w-48 [&_[data-slot=field-label]]:sr-only"
              />
              <Menu>
                <MenuTrigger aria-label={m.media_sort_by({ sort: sortLabels[wanted.sort] })}>
                  <SortIcon />
                  <span className="hidden @md/files:inline">{sortLabels[wanted.sort]}</span>
                </MenuTrigger>
                <MenuContent align="end" container={document.body}>
                  <MenuRadioGroup
                    value={wanted.sort}
                    onValueChange={(sort) => onViewChange({ ...wanted, sort })}
                  >
                    {sorts.map((sort) => (
                      <MenuRadioItem key={sort} value={sort}>
                        {sortLabels[sort]}
                        <MenuItemIndicator className="ml-auto" />
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>
              <SegmentedControl
                aria-label={m.media_look()}
                value={look}
                onValueChange={(value) => {
                  const next = looks.find((one) => one === value)
                  if (!next) return
                  rememberLook(next)
                  setLook(next)
                }}
                // In the dialog on a phone, the search needs the room.
                className={cn(
                  picking && '@max-md/files:hidden',
                  'h-control shrink-0 [&_[data-slot=segmented-control-item]]:h-full [&_[data-slot=segmented-control-item]]:px-2',
                )}
              >
                <SegmentedControlIndicator />
                {looks.map((value) => (
                  <SegmentedControlItem key={value} value={value} aria-label={lookLabels[value][0]}>
                    {lookLabels[value][1]}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
              {canEdit && (
                <FileInputTrigger
                  aria-label={m.media_upload()}
                  {...buttonLook({ variant: picking ? 'secondary' : 'primary' })}
                >
                  <UploadIcon />
                  <span className="hidden @md/files:inline">{m.media_upload()}</span>
                </FileInputTrigger>
              )}
            </div>
          </div>

          {view.place === 'unused' && managing && total > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-muted px-4 py-2 text-sm">
              <p className="mr-auto">
                {view.q
                  ? m.media_unused_found({ count: counted(total) })
                  : m.media_unused_about({
                      count: counted(total),
                      size: formatSize(data.unusedSize),
                    })}
              </p>
              <Button disabled={choosing} onClick={chooseAll}>
                <BusyLabel busy={choosing}>
                  {total > MAX_CHOSEN
                    ? m.media_choose_first({ count: counted(MAX_CHOSEN) })
                    : m.media_choose_all()}
                </BusyLabel>
              </Button>
            </div>
          )}

          <FileInputDropzone
            pasteTarget="document"
            className="group/drop relative flex min-h-0 flex-1 flex-col items-stretch justify-start gap-0 rounded-none border-0 bg-transparent p-0 text-start text-foreground data-disabled:opacity-100"
          >
            <Menu onAction={(action) => act(action as Action)}>
              <MenuContextTrigger
                ref={scroller}
                disabled={picking}
                aria-busy={waiting}
                className={cn(
                  'relative flex min-h-0 flex-1 flex-col overflow-y-auto transition-opacity',
                  waiting && 'opacity-60 delay-150',
                )}
                onContextMenu={(event) => {
                  const file = (event.target as Element).closest<HTMLElement>('[data-file]')
                  const id = file?.dataset.file
                  if (!id) event.preventDefault()
                  else if (!selected.includes(id)) onSelectedChange([id])
                }}
              >
                <div ref={list.header} className="shrink-0">
                  {inside.length > 0 && (
                    <ul
                      aria-label={m.media_folders()}
                      className={cn(
                        'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 px-4 pt-4',
                        // The tree has them, except where there is no room for it.
                        view.place === 'all' && '@2xl/library:hidden',
                      )}
                    >
                      {inside.map((one) => (
                        <li key={one.id}>
                          <parts.Folder
                            // The tree has one with this value too.
                            id={`folder-${one.id}`}
                            value={String(one.id)}
                            className="block rounded-md data-over:outline-2 data-over:outline-ring"
                          >
                            <Button
                              onClick={() => go(one.id)}
                              className="h-touch w-full justify-start gap-2.5 border-border bg-surface px-3 font-medium"
                            >
                              <FolderIcon className="size-5 shrink-0 text-link" />
                              <span className="truncate">{one.name}</span>
                              <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                                {formatCount(countIn(folders, one.id))}
                              </span>
                            </Button>
                          </parts.Folder>
                        </li>
                      ))}
                    </ul>
                  )}
                  {total === 0 && <Nothing view={view} folders={inside.length} canEdit={canEdit} />}
                </div>
                <Images
                  list={list}
                  look={look}
                  total={total}
                  pages={pages}
                  folders={folders}
                  picking={picking}
                  onKeyDown={(event) => {
                    if (!managing || selected.length === 0) return
                    if (event.key === 'Delete') act('remove')
                    if (event.key === 'F2') act('rename')
                  }}
                />
              </MenuContextTrigger>
              <FileMenu many={selected.length > 1} canEdit={canEdit} />
            </Menu>

            {canEdit && (
              <div className="pointer-events-none absolute inset-2 z-20 hidden place-items-center rounded-lg border-2 border-dashed border-primary bg-primary-subtle/90 group-data-dragging/drop:grid">
                <p className="flex items-center gap-2 px-4 text-center text-base font-medium text-link">
                  <UploadIcon className="size-5" />
                  {folder ? m.media_drop_into({ name: folder.name }) : m.media_drop_here()}
                </p>
              </div>
            )}

            {failed.length > 0 && (
              <div
                role="alert"
                className="absolute inset-x-3 top-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-lg border border-danger/25 bg-danger-subtle p-2 pl-4 text-sm text-danger shadow-lg"
              >
                {errorMessage(failed[0].error)}
                <Button onClick={() => failed.forEach(({ refetch }) => void refetch())}>
                  {m.try_again()}
                </Button>
              </div>
            )}
            {!picking && selected.length > 0 && (
              <SelectedBar
                count={selected.length}
                canEdit={canEdit}
                canShow={selected.length === 1}
                className={cn(selected.length === 1 && '@[70rem]/library:hidden')}
                onAct={act}
                onClear={() => onSelectedChange([])}
              />
            )}
            {picking && <UploadTray className="absolute right-3 bottom-3" />}
          </FileInputDropzone>
        </div>

        {!picking && (
          <aside
            aria-label={m.media_details()}
            className="hidden w-76 shrink-0 overflow-y-auto border-l border-border @[70rem]/library:block"
          >
            {one && selected.length === 1 ? (
              <FileDetails
                key={one.id}
                image={one}
                folders={folders}
                canEdit={canEdit}
                onAct={act}
              />
            ) : (
              <Several images={chosen} count={selected.length} canEdit={canEdit} />
            )}
          </aside>
        )}
        {ask?.kind === 'folders' && (
          <Dialog open onOpenChange={close}>
            <DialogBackdrop />
            <DialogContent container={document.body}>
              <div className="flex items-center justify-between">
                <DialogTitle>{m.media_folders()}</DialogTitle>
                <DialogClose
                  aria-label={m.close()}
                  {...buttonLook({ variant: 'ghost', size: 'sm' })}
                >
                  <CloseIcon />
                </DialogClose>
              </div>
              <div className="max-h-[60dvh] overflow-y-auto">
                {tree((place) => {
                  go(place)
                  close()
                })}
              </div>
              {managing && (
                <StorageButton data={data} onClick={() => setAsk({ kind: 'storage' })} />
              )}
            </DialogContent>
          </Dialog>
        )}
      </parts.Root>

      {open !== undefined && one && (
        <FileDialog
          image={one}
          index={openPosition}
          total={total}
          folders={folders}
          canEdit={canEdit}
          onStep={(to) => void step(to)}
          onAct={act}
          onClose={() => onOpenChange?.(undefined)}
        />
      )}
      {ask?.kind === 'storage' && <StorageDialog data={data} onClose={close} />}
      {ask?.kind === 'crop' && <CropDialog image={ask.image} onSaved={follow} onClose={close} />}
      {ask?.kind === 'replace' && (
        <ReplaceDialog image={ask.image} onReplaced={follow} onClose={close} />
      )}
      {ask?.kind === 'rename' && <RenameImage image={ask.image} onClose={close} />}
      {ask?.kind === 'move' && (
        <MoveImages
          ids={ask.ids}
          folders={folders}
          onMoved={() => onSelectedChange(open === undefined ? [] : [open])}
          onClose={close}
        />
      )}
      {ask?.kind === 'remove' && (
        <RemoveImages images={ask.images} onRemoved={afterwards} onClose={close} />
      )}
      {ask?.kind === 'download' && <DownloadImages images={ask.images} onClose={close} />}
      {ask && 'folder' in ask && (
        <FolderDialog
          ask={ask}
          folders={folders}
          onAdded={go}
          onRemoved={(gone) => {
            if (gone.id === view.place) go(gone.parentId ?? 'all')
          }}
          onClose={close}
        />
      )}
      {ask?.kind === 'new-folder' && (
        <FolderDialog
          ask={ask}
          folders={folders}
          onAdded={go}
          onRemoved={() => {}}
          onClose={close}
        />
      )}
    </FileInput>
  )
}

/** Follows the scroll on its own: what is around it would be too much to render again each time. */
function Images({
  list,
  look,
  total,
  pages,
  folders,
  picking,
  onKeyDown,
}: {
  list: Rows
  look: Look
  total: number
  pages: ReadonlyMap<number, ReadonlyArray<MediaImage>>
  folders: ReadonlyArray<Folder>
  picking: boolean
  onKeyDown: (event: KeyboardEvent) => void
}) {
  const { columns, virtual } = list
  const at = (index: number) => pages.get(Math.floor(index / PAGE) + 1)?.[index % PAGE]
  const rows = useShownRows(list)
  return (
    <parts.Files
      ref={list.list}
      aria-label={m.media_images()}
      onFocus={(event) => {
        const file = event.target.closest<HTMLElement>('[data-index]')
        if (file) list.setFocused(Number(file.dataset.index))
      }}
      onKeyDown={onKeyDown}
      className={cn('relative shrink-0 grow select-none', total === 0 && 'invisible')}
      // Below the last row there's room for the bar with what can be done.
      style={{ minHeight: total > 0 ? virtual.size() + PADDING + 80 : 0 }}
    >
      <parts.Lasso className="pointer-events-none absolute z-10 rounded-xs border border-primary bg-primary/10" />
      {rows.map(({ index, start }) => {
        const from = index * columns
        return (
          <ImageRow
            key={index}
            virtual={virtual}
            index={index}
            start={start}
            look={look}
            columns={columns}
            first={from}
            total={total}
            images={Array.from(
              { length: Math.max(0, Math.min(columns, total - from)) },
              (_, column) => at(from + column),
            )}
            folders={folders}
            picking={picking}
          />
        )
      })}
    </parts.Files>
  )
}

function limit(keys: ReadonlyArray<string>) {
  if (keys.length <= MAX_CHOSEN) return keys
  toast.error(m.media_choose_up_to({ count: counted(MAX_CHOSEN) }))
  return keys.slice(0, MAX_CHOSEN)
}

function Nothing({
  view: { q, place },
  folders,
  canEdit,
}: {
  view: LibraryView
  folders: number
  canEdit: boolean
}) {
  return (
    <div className="grid place-items-center gap-3 px-6 py-20 text-center text-sm">
      <ImagesIcon className="size-10 text-muted-foreground" />
      <p className="font-medium">
        {q
          ? m.media_nothing_found()
          : place === 'unused'
            ? m.media_all_in_use()
            : place === 'loose'
              ? m.media_all_in_folders()
              : place === 'all'
                ? m.media_no_images()
                : folders > 0
                  ? m.media_only_folders()
                  : m.media_empty_folder()}
      </p>
      {!q && canEdit && place !== 'unused' && place !== 'loose' && (
        <p className="text-muted-foreground">
          <span className="pointer-coarse:hidden">{m.media_how_to_upload()}</span>
          <span className="hidden pointer-coarse:inline">{m.media_how_to_upload_touch()}</span>
        </p>
      )}
    </div>
  )
}

function FileMenu({ many, canEdit }: { many: boolean; canEdit: boolean }) {
  return (
    <MenuContent
      container={document.body}
      aria-label={m.media_chosen_images()}
      className="whitespace-nowrap"
    >
      {!many && (
        <>
          <MenuItem value="show">{m.media_view_large()}</MenuItem>
          {canEdit && (
            <>
              <MenuItem value="crop">{m.media_crop_menu()}</MenuItem>
              <MenuItem value="replace">{m.media_replace_menu()}</MenuItem>
              <MenuItem value="rename" shortcut="F2">
                {m.media_rename()}
              </MenuItem>
            </>
          )}
          <MenuItem value="copy">{m.media_copy_link()}</MenuItem>
        </>
      )}
      {canEdit && <MenuItem value="move">{m.media_move_menu()}</MenuItem>}
      <MenuItem value="download">{m.media_download()}</MenuItem>
      {canEdit && (
        <>
          <MenuSeparator />
          <MenuItem value="remove" destructive shortcut="Delete">
            {m.delete()}
          </MenuItem>
        </>
      )}
    </MenuContent>
  )
}

function SelectedBar({
  count,
  canEdit,
  canShow,
  className,
  onAct,
  onClear,
}: {
  count: number
  canEdit: boolean
  canShow: boolean
  className?: string
  onAct: (action: Action) => void
  onClear: () => void
}) {
  return (
    <div
      role="group"
      aria-label={m.media_chosen_images()}
      className={cn(
        'absolute inset-x-3 bottom-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-lg border border-border-strong bg-surface p-2 pl-4 shadow-lg @max-lg/files:w-full @max-lg/files:pl-2 @max-lg/files:[&>button:not(:last-child)]:order-1 @max-lg/files:[&>button:not(:last-child)]:grow @max-lg/files:[&>p]:pl-2',
        className,
      )}
    >
      {/* On a phone the buttons have a line of their own. */}
      <p
        role="status"
        className="mr-2 text-sm font-medium whitespace-nowrap @max-lg/files:grow @max-lg/files:basis-[calc(100%-5rem)]"
      >
        {m.media_selected({ count: counted(count) })}
      </p>
      {canShow && <Button onClick={() => onAct('show')}>{m.media_details()}</Button>}
      {canEdit && (
        <Button onClick={() => onAct('move')}>
          <FolderIcon />
          <span className="@max-lg/files:sr-only">{m.media_move_to_folder()}</span>
        </Button>
      )}
      <Button onClick={() => onAct('download')} aria-label={m.media_download()}>
        <DownloadIcon />
      </Button>
      {canEdit && (
        <Button variant="danger" onClick={() => onAct('remove')}>
          {m.delete()}
        </Button>
      )}
      <Button variant="ghost" aria-label={m.clear()} onClick={onClear}>
        <CloseIcon />
      </Button>
    </div>
  )
}

/** Beside the images, when not exactly one is selected. */
function Several({
  images,
  count,
  canEdit,
}: {
  images: ReadonlyArray<Chosen>
  count: number
  canEdit: boolean
}) {
  if (count === 0)
    return (
      <div className="grid gap-3 p-card text-sm text-muted-foreground">
        <p className="font-medium text-foreground">{m.media_choose_to_see()}</p>
        <ul className="grid gap-2">
          <li>{m.media_tip_rectangle()}</li>
          {canEdit && (
            <>
              <li>{m.media_tip_drag()}</li>
              <li>{m.media_tip_menu()}</li>
              <li>{m.media_tip_upload()}</li>
            </>
          )}
        </ul>
      </div>
    )
  const unused = images.filter(({ uses }) => uses === 0).length
  return (
    <div className="grid gap-4 p-card">
      <div className="grid grid-cols-3 gap-2">
        {images.slice(0, 9).map(({ id }) => (
          <img
            key={id}
            src={`${imageUrl(id)}?size=thumb`}
            alt=""
            className="aspect-square w-full rounded-sm border border-border bg-muted object-cover"
          />
        ))}
      </div>
      <p className="text-sm">
        <span className="font-medium">
          {m.media_count_and_size({
            count: counted(count),
            size: formatSize(images.reduce((sum, { size }) => sum + size, 0)),
          })}
        </span>
        {unused < count && (
          <span className="block text-muted-foreground">
            {m.media_of_them_in_use({ count: counted(count - unused) })}
          </span>
        )}
      </p>
    </div>
  )
}
