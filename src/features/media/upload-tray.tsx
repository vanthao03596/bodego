import { useQueryClient } from '@tanstack/react-query'
import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress'
import { useEffect } from 'react'

import { Button } from '../../components/button'
import { AlertIcon, CloseIcon } from '../../components/icons'
import { counted, formatCount } from '../../lib/format'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { imageUrl } from '../products/model'
import { nameOf } from './model'
import type { MediaImage } from './model'
import { clearUploads, retryUploads, stopUploads, useUploads } from './uploads'

/** Rows of files that didn't arrive, or that were there already. More would only be scrolled past. */
const MAX_ROWS = 30
/** How long it stays when nothing is left to read, in milliseconds. */
const STAYS = 4000

/** What became of the uploaded files. */
export function UploadTray({
  onShow,
  className,
}: {
  /** Shows an image that was there already. */
  onShow?: (image: MediaImage) => void
  className?: string
}) {
  const client = useQueryClient()
  const uploads = useUploads()
  const left = uploads.filter(({ state }) => state === 'waiting' || state === 'uploading').length
  const failed = uploads.filter(({ state }) => state === 'failed')
  const existing = uploads.filter(({ state }) => state === 'existing')
  const done = uploads.length - left
  const waiting = uploads.some(({ state }) => state === 'waiting')
  const quiet = uploads.length > 0 && left + failed.length + existing.length === 0
  useEffect(() => {
    if (!quiet) return
    const timer = setTimeout(clearUploads, STAYS)
    return () => clearTimeout(timer)
  }, [quiet])
  if (uploads.length === 0) return null

  const arrived = done - failed.length - existing.length
  const title =
    left > 0
      ? m.media_uploading({ done: formatCount(done), total: formatCount(uploads.length) })
      : failed.length > 0
        ? m.media_uploads_failed({ count: counted(failed.length) })
        : arrived > 0
          ? m.media_uploads_done({ count: counted(arrived) })
          : m.media_all_there_already()
  return (
    <section
      aria-label={m.media_uploads()}
      className={cn(
        'z-20 w-80 max-w-[calc(100%-1.5rem)] rounded-lg border border-border-strong bg-surface shadow-lg',
        className,
      )}
    >
      <div className="flex min-h-touch items-center gap-1 py-1 pr-1.5 pl-3">
        <p role="status" className="mr-auto text-sm font-medium tabular-nums">
          {title}
        </p>
        {left === 0 && failed.some(({ again }) => again) && (
          <Button variant="ghost" size="sm" onClick={() => retryUploads(client)}>
            {m.try_again()}
          </Button>
        )}
        {left === 0 ? (
          <Button variant="ghost" size="sm" aria-label={m.close()} onClick={clearUploads}>
            <CloseIcon />
          </Button>
        ) : (
          waiting && (
            <Button variant="ghost" size="sm" onClick={stopUploads}>
              {m.media_stop()}
            </Button>
          )
        )}
      </div>
      {left > 0 && (
        <Progress
          aria-label={title}
          value={(done / uploads.length) * 100}
          className="gap-0 px-3 pb-3"
        >
          <ProgressTrack>
            <ProgressIndicator />
          </ProgressTrack>
        </Progress>
      )}
      {failed.length + existing.length > 0 && (
        <ul className="max-h-48 overflow-y-auto border-t border-divider px-3 py-1 text-sm">
          {failed.slice(0, MAX_ROWS).map(({ key, file, error }) => (
            <li key={key} className="flex items-start gap-2 py-1.5 text-danger">
              <AlertIcon className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate" title={file.name}>
                  {file.name}
                </span>
                <span className="block text-xs">{error}</span>
              </span>
            </li>
          ))}
          {existing.slice(0, MAX_ROWS).map(({ key, file, image }) => (
            <li key={key} className="flex items-center gap-2 py-1.5">
              <img
                src={`${imageUrl(image!.id)}?size=thumb`}
                alt=""
                className="size-8 shrink-0 rounded-sm border border-border object-cover"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={file.name}>
                  {file.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {m.media_there_already({ name: nameOf(image!) })}
                </span>
              </span>
              {onShow && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="flush-r shrink-0"
                  aria-label={m.media_show_name({ name: nameOf(image!) })}
                  onClick={() => onShow(image!)}
                >
                  {m.media_show()}
                </Button>
              )}
            </li>
          ))}
          {[failed, existing].map(
            (list) =>
              list.length > MAX_ROWS && (
                <li key={list[0].state} className="py-1.5 text-muted-foreground">
                  {list === failed
                    ? m.media_more_failed({ count: counted(list.length - MAX_ROWS) })
                    : m.media_more_there_already({ count: counted(list.length - MAX_ROWS) })}
                </li>
              ),
          )}
        </ul>
      )}
    </section>
  )
}
