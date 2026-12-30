import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from '@ui-sdk/react/progress'
import { useEffect, useEffectEvent, useState } from 'react'

import { ConfirmDialog } from '../../components/confirm-dialog'
import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { toast } from '../../components/toaster'
import { ApiError } from '../../lib/api/errors'
import { download } from '../../lib/download'
import { counted, formatCount } from '../../lib/format'
import { m } from '../../lib/text'
import { errorMessage } from '../../lib/utils'
import {
  addFolder,
  changeFolder,
  deleteFolder,
  deleteImages,
  imageQuery,
  moveImages,
  renameImage,
} from './api'
import { UseList } from './file-details'
import { FolderChoice } from './folder-tree'
import type { FolderAsk } from './folder-tree'
import { nameOf, within } from './model'
import type { Chosen, Folder, MediaImage } from './model'
import { zipImages } from './zip'

interface Closes {
  onClose: () => void
}

/** Asks for one name. */
function NameDialog({
  title,
  label,
  submitLabel,
  value,
  maxLength,
  pending,
  error,
  onSave,
  onClose,
}: Closes & {
  title: string
  label: string
  submitLabel: string
  value: string
  maxLength: number
  pending: boolean
  error: Error | null
  onSave: (name: string) => void
}) {
  const [name, setName] = useState(value)
  const wrong = error instanceof ApiError ? error.fieldErrors.name : undefined
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      pending={pending}
      error={wrong ? null : error}
      disabled={!name.trim()}
      onSubmit={() => (name.trim() === value ? onClose() : onSave(name.trim()))}
      onClose={onClose}
    >
      <TextField
        label={label}
        value={name}
        error={wrong}
        maxLength={maxLength}
        autoComplete="off"
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
      />
    </FormDialog>
  )
}

export function RenameImage({ image, onClose }: Closes & { image: MediaImage }) {
  const rename = useMutation(renameImage())
  return (
    <NameDialog
      title={m.media_rename_image()}
      label={m.media_name()}
      submitLabel={m.save()}
      value={image.name}
      maxLength={200}
      pending={rename.isPending}
      error={rename.error}
      onSave={(name) => rename.mutate({ id: image.id, name }, { onSuccess: onClose })}
      onClose={onClose}
    />
  )
}

export function NewFolder({
  parentId,
  onAdded,
  onClose,
}: Closes & { parentId: number | null; onAdded: (id: number) => void }) {
  const add = useMutation(addFolder())
  return (
    <NameDialog
      title={m.media_new_folder()}
      label={m.media_folder_name()}
      submitLabel={m.media_create_folder()}
      value=""
      maxLength={100}
      pending={add.isPending}
      error={add.error}
      onSave={(name) =>
        add.mutate(
          { name, parentId },
          {
            onSuccess: ({ id }) => {
              onClose()
              onAdded(id)
            },
          },
        )
      }
      onClose={onClose}
    />
  )
}

function RenameFolder({ folder, onClose }: Closes & { folder: Folder }) {
  const change = useMutation(changeFolder(folder.id))
  return (
    <NameDialog
      title={m.media_rename_folder()}
      label={m.media_folder_name()}
      submitLabel={m.save()}
      value={folder.name}
      maxLength={100}
      pending={change.isPending}
      error={change.error}
      onSave={(name) => change.mutate({ name }, { onSuccess: onClose })}
      onClose={onClose}
    />
  )
}

function MoveFolder({
  folder,
  folders,
  onClose,
}: Closes & { folder: Folder; folders: ReadonlyArray<Folder> }) {
  const [target, setTarget] = useState<number | null>()
  const change = useMutation(changeFolder(folder.id))
  const inside = new Set(within(folders, folder.id))
  return (
    <FormDialog
      title={m.media_move_folder_name({ name: folder.name })}
      submitLabel={m.media_move_here()}
      pending={change.isPending}
      error={change.error}
      disabled={target === undefined || target === folder.parentId}
      onSubmit={() => change.mutate({ parentId: target }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <FolderChoice
        folders={folders.filter((one) => !inside.has(one))}
        noneLabel={m.media_top_level()}
        value={target}
        onValueChange={setTarget}
      />
    </FormDialog>
  )
}

function RemoveFolder({
  folder,
  onRemoved,
  onClose,
}: Closes & { folder: Folder; onRemoved: () => void }) {
  const remove = useMutation(deleteFolder())
  return (
    <ConfirmDialog
      title={m.media_delete_folder_name({ name: folder.name })}
      description={m.media_delete_folder_keeps()}
      confirmLabel={m.media_delete_folder()}
      pending={remove.isPending}
      error={remove.error ? errorMessage(remove.error) : undefined}
      onConfirm={() =>
        remove.mutate(folder.id, {
          onSuccess: () => {
            onClose()
            onRemoved()
          },
        })
      }
      onCancel={onClose}
    />
  )
}

/** Adds, renames, moves or deletes a folder. */
export function FolderDialog({
  ask,
  folders,
  onAdded,
  onRemoved,
  onClose,
}: Closes & {
  ask: FolderAsk
  folders: ReadonlyArray<Folder>
  onAdded: (id: number) => void
  onRemoved: (folder: Folder) => void
}) {
  switch (ask.kind) {
    case 'new-folder':
      return <NewFolder parentId={ask.parentId} onAdded={onAdded} onClose={onClose} />
    case 'rename-folder':
      return <RenameFolder folder={ask.folder} onClose={onClose} />
    case 'move-folder':
      return <MoveFolder folder={ask.folder} folders={folders} onClose={onClose} />
    case 'remove-folder':
      return (
        <RemoveFolder
          folder={ask.folder}
          onRemoved={() => onRemoved(ask.folder)}
          onClose={onClose}
        />
      )
  }
}

export function MoveImages({
  ids,
  folders,
  onMoved,
  onClose,
}: Closes & { ids: ReadonlyArray<string>; folders: ReadonlyArray<Folder>; onMoved: () => void }) {
  const [target, setTarget] = useState<number | null>()
  const move = useMutation(moveImages())
  return (
    <FormDialog
      title={m.media_move_images({ count: counted(ids.length) })}
      submitLabel={m.media_move_here()}
      pending={move.isPending}
      error={move.error}
      disabled={target === undefined}
      onSubmit={() =>
        move.mutate(
          { ids, folderId: target ?? null },
          {
            onSuccess: ({ count }) => {
              onClose()
              onMoved()
              toast.success(m.media_moved({ count: counted(count) }))
            },
          },
        )
      }
      onClose={onClose}
    >
      <FolderChoice
        folders={folders}
        noneLabel={m.media_into_no_folder()}
        value={target}
        onValueChange={setTarget}
      />
    </FormDialog>
  )
}

/** What a product or the website shows stays: taking it away there comes first. */
export function RemoveImages({
  images,
  onRemoved,
  onClose,
}: Closes & { images: ReadonlyArray<Chosen>; onRemoved: () => void }) {
  const free = images.filter(({ uses }) => uses === 0)
  const used = images.length - free.length
  const remove = useMutation(deleteImages())
  if (free.length === 0) return <CantRemove images={images} onClose={onClose} />
  return (
    <ConfirmDialog
      title={
        images.length === 1
          ? m.media_delete_name({ name: nameOf(images[0]) })
          : m.media_delete_images({ count: counted(free.length) })
      }
      description={
        used > 0
          ? m.media_delete_keeps_used({ count: counted(used) })
          : m.media_delete_cant_be_undone()
      }
      confirmLabel={
        images.length === 1
          ? m.media_delete_image()
          : m.media_delete_count({ count: counted(free.length) })
      }
      pending={remove.isPending}
      error={remove.error ? errorMessage(remove.error) : undefined}
      onConfirm={() =>
        remove.mutate(
          { ids: free.map(({ id }) => id) },
          {
            onSuccess: ({ count }) => {
              onClose()
              onRemoved()
              // Someone can have started to use one, or have deleted it, since the page was loaded.
              if (count > 0) toast.success(m.media_deleted({ count: counted(count) }))
              if (count < free.length)
                toast.error(m.media_not_deleted({ count: counted(free.length - count) }))
            },
          },
        )
      }
      onCancel={onClose}
    />
  )
}

function CantRemove({ images, onClose }: Closes & { images: ReadonlyArray<Chosen> }) {
  const only = images.length === 1 ? images[0] : undefined
  const { data } = useQuery({ ...imageQuery(images[0].id), enabled: only !== undefined })
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent container={document.body}>
        <DialogTitle>{only ? m.media_image_is_in_use() : m.media_images_are_in_use()}</DialogTitle>
        <DialogDescription>
          {only ? m.media_take_out_of() : m.media_take_out_before()}
        </DialogDescription>
        {only && data && <UseList uses={data.usedBy} total={data.uses} />}
        <div className="flex justify-end">
          <DialogClose>{m.close()}</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Puts several images into one file, and closes by itself. */
export function DownloadImages({ images, onClose }: Closes & { images: ReadonlyArray<Chosen> }) {
  const [done, setDone] = useState(0)
  const start = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const zip = await zipImages(images, { signal, onProgress: setDone })
      if (signal.aborted) return
      download(zip, `${m.media_zip_name()}.zip`)
    } catch (cause) {
      if (signal.aborted) return
      toast.error(errorMessage(cause))
    }
    onClose()
  })
  useEffect(() => {
    const stop = new AbortController()
    void start(stop.signal)
    return () => stop.abort()
  }, [])
  return (
    <Dialog open closeOnOutsidePress={false} onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent container={document.body}>
        <DialogTitle>{m.media_downloading({ count: counted(images.length) })}</DialogTitle>
        <Progress value={(done / images.length) * 100}>
          <ProgressLabel className="font-normal text-muted-foreground tabular-nums">
            {m.media_progress({ done: formatCount(done), total: formatCount(images.length) })}
          </ProgressLabel>
          <ProgressTrack>
            <ProgressIndicator />
          </ProgressTrack>
        </Progress>
        <div className="flex justify-end">
          <DialogClose>{m.cancel()}</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
