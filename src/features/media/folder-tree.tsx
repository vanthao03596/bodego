import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from '@ui-sdk/react/tree'
import { memo, useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '../../components/button'
import { ChevronRightIcon, ImagesIcon, MoreIcon } from '../../components/icons'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/menu'
import { formatCount } from '../../lib/format'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { BroomIcon, FolderIcon, FolderPlusIcon } from './icons'
import { countIn, pathTo } from './model'
import type { Folder, Folders, Place } from './model'
import { parts } from './parts'

export const placeLabels = {
  all: m.media_all(),
  loose: m.media_loose(),
  unused: m.media_unused(),
}

/** What someone wants to do with folders. It opens a dialog. */
export type FolderAsk =
  | { kind: 'new-folder'; parentId: number | null }
  | { kind: 'rename-folder' | 'move-folder' | 'remove-folder'; folder: Folder }

const childrenOf = (folders: ReadonlyArray<Folder>, parentId: number | null) =>
  folders.filter((folder) => folder.parentId === parentId)

const labelLook =
  'group/row relative gap-0! p-0! pointer-coarse:h-touch! data-selected:text-foreground'
const rowLook =
  'flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pr-1 pl-[calc(0.5rem+(var(--tree-level)-1)*1rem)] data-over:bg-primary data-over:text-primary-foreground data-over:**:text-primary-foreground'
const countLook = 'ml-auto pr-1 text-xs font-normal text-muted-foreground tabular-nums'

export function FolderMenu({
  folder,
  onAsk,
  ...trigger
}: {
  folder: Folder
  onAsk: (ask: FolderAsk) => void
  className?: string
  tabIndex?: number
}) {
  return (
    <Menu>
      <MenuTrigger
        variant="ghost"
        size="sm"
        aria-label={m.actions_for({ name: folder.name })}
        onClick={(event) => event.stopPropagation()}
        {...trigger}
      >
        <MoreIcon />
      </MenuTrigger>
      <MenuContent container={document.body}>
        <MenuItem value="add" onSelect={() => onAsk({ kind: 'new-folder', parentId: folder.id })}>
          {m.media_add_folder_inside()}
        </MenuItem>
        <MenuItem value="rename" onSelect={() => onAsk({ kind: 'rename-folder', folder })}>
          {m.media_rename()}
        </MenuItem>
        <MenuItem value="move" onSelect={() => onAsk({ kind: 'move-folder', folder })}>
          {m.media_move_folder()}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          value="remove"
          destructive
          onSelect={() => onAsk({ kind: 'remove-folder', folder })}
        >
          {m.media_delete_folder()}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

export const FolderTree = memo(function FolderTree({
  data,
  place,
  onGo,
  onAsk,
}: {
  data: Folders
  place: Place
  onGo: (place: Place) => void
  /** Only for who can change them. */
  onAsk?: (ask: FolderAsk) => void
}) {
  const { folders } = data
  // The first level, and what leads to the open one.
  const [expanded, setExpanded] = useState(() => [
    ...new Set(
      [
        ...childrenOf(folders, null),
        ...(typeof place === 'number' ? pathTo(folders, place) : []),
      ].map(({ id }) => String(id)),
    ),
  ])

  const branch = (parentId: number | null): ReactNode =>
    childrenOf(folders, parentId).map((folder) => {
      const inside = childrenOf(folders, folder.id).length > 0
      return (
        <TreeItem key={folder.id} value={String(folder.id)}>
          <TreeItemLabel className={labelLook}>
            <parts.Folder value={String(folder.id)} className={rowLook}>
              {inside ? (
                <TreeItemIndicator className="-mx-0.5 rotate-0! data-expanded:rotate-90!">
                  <ChevronRightIcon className="size-3.5" />
                </TreeItemIndicator>
              ) : (
                <span className="w-2.5 shrink-0" />
              )}
              <FolderIcon className="size-4 shrink-0 text-link" />
              <span className="truncate" title={folder.name}>
                {folder.name}
              </span>
              <span
                className={cn(
                  countLook,
                  onAsk &&
                    'group-hover/row:invisible group-has-data-open/row:invisible pointer-coarse:visible! pointer-coarse:mr-10',
                )}
              >
                {formatCount(countIn(folders, folder.id))}
              </span>
            </parts.Folder>
            {onAsk && (
              <FolderMenu
                folder={folder}
                onAsk={onAsk}
                // The keyboard finds it above the images, once the folder is open.
                tabIndex={-1}
                className="absolute! right-0.5 h-6! w-6! opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-open:opacity-100 pointer-coarse:h-touch! pointer-coarse:w-touch! pointer-coarse:opacity-100"
              />
            )}
          </TreeItemLabel>
          {inside && <TreeGroup>{branch(folder.id)}</TreeGroup>}
        </TreeItem>
      )
    })

  return (
    <Tree
      aria-label={m.media_folders()}
      className="max-w-none"
      value={String(place)}
      onValueChange={(next) => {
        if (next) onGo(next in placeLabels ? (next as Place) : Number(next))
      }}
      expandOnPress={false}
      expanded={expanded}
      onExpandedChange={setExpanded}
    >
      <TreeItem value="all">
        <TreeItemLabel className={labelLook}>
          <span className={rowLook}>
            <ImagesIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{placeLabels.all}</span>
            <span className={countLook}>{formatCount(data.count)}</span>
          </span>
        </TreeItemLabel>
      </TreeItem>
      <TreeItem value="loose">
        <TreeItemLabel className={labelLook}>
          <parts.Folder value="loose" className={rowLook}>
            <span className="grid size-4 shrink-0 place-items-center">
              <span className="size-2.5 rounded-xs border border-dashed border-input" />
            </span>
            <span className="truncate">{placeLabels.loose}</span>
            <span className={countLook}>{formatCount(data.loose)}</span>
          </parts.Folder>
        </TreeItemLabel>
      </TreeItem>
      <TreeItem value="unused">
        <TreeItemLabel className={labelLook}>
          <span className={rowLook}>
            <BroomIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{placeLabels.unused}</span>
            <span className={countLook}>{formatCount(data.unused)}</span>
          </span>
        </TreeItemLabel>
      </TreeItem>
      <div
        role="presentation"
        className="flex min-h-control-sm items-center justify-between pt-4 pb-1 pl-2"
      >
        <span className="text-xs font-medium text-muted-foreground">{m.media_folders()}</span>
        {onAsk && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={m.media_new_folder()}
            onClick={() =>
              onAsk({ kind: 'new-folder', parentId: typeof place === 'number' ? place : null })
            }
          >
            <FolderPlusIcon />
          </Button>
        )}
      </div>
      {branch(null)}
    </Tree>
  )
})

/** Chooses a folder, or none. */
export function FolderChoice({
  folders,
  noneLabel,
  value,
  onValueChange,
}: {
  folders: ReadonlyArray<Folder>
  noneLabel: string
  /** Undefined until something is chosen. */
  value: number | null | undefined
  onValueChange: (value: number | null) => void
}) {
  const branch = (parentId: number | null): ReactNode =>
    childrenOf(folders, parentId).map((folder) => (
      <TreeItem key={folder.id} value={String(folder.id)}>
        <TreeItemLabel className={labelLook}>
          <span className={rowLook}>
            <FolderIcon className="size-4 shrink-0 text-link" />
            <span className="truncate">{folder.name}</span>
          </span>
        </TreeItemLabel>
        {childrenOf(folders, folder.id).length > 0 && <TreeGroup>{branch(folder.id)}</TreeGroup>}
      </TreeItem>
    ))
  return (
    <div className="max-h-72 overflow-y-auto rounded-md border border-border p-2">
      <Tree
        aria-label={m.media_folders()}
        className="max-w-none"
        defaultExpanded={folders.map(({ id }) => String(id))}
        expandOnPress={false}
        value={value === undefined ? null : String(value ?? 'none')}
        onValueChange={(next) => next && onValueChange(next === 'none' ? null : Number(next))}
      >
        {branch(null)}
        <TreeItem value="none">
          <TreeItemLabel className={labelLook}>
            <span className={rowLook}>
              <ImagesIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{noneLabel}</span>
            </span>
          </TreeItemLabel>
        </TreeItem>
      </Tree>
    </div>
  )
}

/** Where the images on screen are. */
export function Crumbs({
  folders,
  place,
  onGo,
  onAsk,
}: {
  folders: ReadonlyArray<Folder>
  place: Place
  onGo: (place: Place) => void
  onAsk?: (ask: FolderAsk) => void
}) {
  const path = typeof place === 'number' ? pathTo(folders, place) : []
  const open = path.at(-1)
  const root = typeof place === 'number' ? 'all' : place
  return (
    <nav aria-label={m.media_path()} className="flex min-w-0 items-center text-sm">
      <Button
        variant="ghost"
        size="sm"
        aria-current={open ? undefined : 'page'}
        className={cn('flush-l', !open && 'font-semibold')}
        onClick={() => onGo(root)}
      >
        {placeLabels[root]}
      </Button>
      {path.map((folder) => (
        <span key={folder.id} className="flex min-w-0 items-center">
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <Button
            variant="ghost"
            size="sm"
            aria-current={folder === open ? 'page' : undefined}
            className={cn('min-w-0', folder === open && 'font-semibold')}
            onClick={() => onGo(folder.id)}
          >
            <span className="truncate">{folder.name}</span>
          </Button>
        </span>
      ))}
      {open && onAsk && <FolderMenu folder={open} onAsk={onAsk} />}
    </nav>
  )
}
