import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'

import { Button } from '../../components/button'
import { AlertIcon } from '../../components/icons'
import { buttonLook } from '../../components/styles'
import { BusyLabel, Spinner } from '../../components/ui'
import { counted } from '../../lib/format'
import { m } from '../../lib/text'
import { cn, errorMessage } from '../../lib/utils'
import { storageQuery } from './api'
import { ServerIcon } from './icons'
import { formatSize } from './model'
import type { Folders, Storage } from './model'

const names: Record<Storage['store'], string> = {
  database: m.media_store_database(),
  local: m.media_store_local(),
  s3: m.media_store_s3(),
}
const about: Record<Storage['store'], string> = {
  database: m.media_store_database_about(),
  local: m.media_store_local_about(),
  s3: m.media_store_s3_about(),
}

/** In the corner of the library: where the images are, and whether something is wrong there. */
export function StorageButton({ data, onClick }: { data: Folders; onClick: () => void }) {
  const { data: storage } = useQuery(storageQuery)
  const broken = storage && !storage.works
  return (
    <Button
      variant="ghost"
      className="h-auto w-full justify-start gap-2.5 px-2 py-1.5 text-left"
      onClick={onClick}
    >
      {broken ? (
        <AlertIcon className="size-4 shrink-0 text-danger" />
      ) : (
        <ServerIcon className="size-4 shrink-0" />
      )}
      <span className="grid min-w-0 text-xs font-normal">
        <span className={cn('truncate', broken && 'text-danger')}>
          {broken
            ? m.media_storage_broken_short()
            : storage
              ? names[storage.store]
              : m.media_storage()}
        </span>
        <span className="truncate text-muted-foreground tabular-nums">
          {m.media_count_and_size({ count: counted(data.count), size: formatSize(data.size) })}
        </span>
      </span>
    </Button>
  )
}

/** Where the files are. The server's settings say so, and nothing of them can be changed here. */
export function StorageDialog({ data, onClose }: { data: Folders; onClose: () => void }) {
  const client = useQueryClient()
  const { data: storage, error, isFetching } = useQuery(storageQuery)
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent container={document.body} className="max-w-lg sm:w-full">
        <DialogTitle>{m.media_storage()}</DialogTitle>
        <DialogDescription>
          {m.media_count_and_size({ count: counted(data.count), size: formatSize(data.size) })}
        </DialogDescription>
        {!storage && (error ? <p role="alert">{errorMessage(error)}</p> : <Spinner />)}
        {storage && (
          <div className="grid gap-3 text-sm">
            <div className="flex items-start gap-3 rounded-md border border-border p-3">
              <ServerIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="grid min-w-0 gap-0.5">
                <p className="font-medium">{names[storage.store]}</p>
                {storage.where && <p className="font-mono text-xs break-all">{storage.where}</p>}
                <p className="text-muted-foreground">{about[storage.store]}</p>
              </div>
            </div>
            {!storage.works && (
              <p role="alert" className="text-danger">
                {m.media_storage_broken()}
              </p>
            )}
            {storage.waiting > storage.stuck && (
              <p>{m.media_storage_moving({ count: counted(storage.waiting - storage.stuck) })}</p>
            )}
            {storage.stuck > 0 && (
              <p role="alert" className="text-danger">
                {m.media_storage_stuck({ count: counted(storage.stuck) })}
              </p>
            )}
            <p className="text-muted-foreground">{m.media_storage_change()}</p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={isFetching} onClick={() => client.invalidateQueries(storageQuery)}>
            <BusyLabel busy={isFetching}>{m.media_storage_check()}</BusyLabel>
          </Button>
          <DialogClose {...buttonLook({ variant: 'primary' })}>{m.close()}</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
