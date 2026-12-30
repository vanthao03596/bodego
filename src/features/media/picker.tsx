import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ComponentProps } from 'react'

import { Button } from '../../components/button'
import { counted } from '../../lib/format'
import { m } from '../../lib/text'
import { imageUrl } from '../products/model'
import { Library } from './library'
import { firstView } from './model'
import { addUploads, withUploaded } from './uploads'

/** As many of the chosen ones as fit beside the buttons. */
const MAX_SHOWN = 8

interface MediaPickerProps {
  title: string
  /** How many can be chosen: with 1, another one takes its place. */
  max?: number
  /** To upload at once, and choose. */
  files?: ReadonlyArray<File>
  onPick: (ids: ReadonlyArray<string>) => void
  onClose: () => void
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}

/** The library in a dialog, wherever something needs an image. */
export function MediaPicker({
  title,
  max = 1,
  files,
  onPick,
  onClose,
  finalFocus,
}: MediaPickerProps) {
  const client = useQueryClient()
  const [view, setView] = useState(firstView)
  const [selected, setSelected] = useState<ReadonlyArray<string>>([])
  const tooMany = selected.length > max
  const uploaded = useRef(false)
  const upload = useEffectEvent(() => {
    if (uploaded.current || !files?.length) return
    uploaded.current = true // React's strict mode runs effects twice.
    addUploads(client, files, {
      folderId: null,
      onUploaded: ({ id }) => setSelected((ids) => withUploaded(ids, id)),
    })
  })
  useEffect(() => upload(), [])
  return (
    <Dialog open onOpenChange={onClose} closeOnOutsidePress={false}>
      <DialogBackdrop />
      <DialogContent
        container={document.body}
        data-media-picker
        finalFocus={finalFocus}
        className="flex h-[min(46rem,calc(100dvh-2rem))] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0"
        // It can stand in a form, which a search would submit.
        onSubmit={(event) => event.stopPropagation()}
      >
        <DialogTitle className="border-b border-border px-card py-3.5">{title}</DialogTitle>
        <div className="min-h-0 flex-1">
          <Library
            view={view}
            onViewChange={setView}
            selected={selected}
            onSelectedChange={setSelected}
            picking
            single={max === 1}
          />
        </div>
        <footer className="flex items-center gap-2 border-t border-border px-4 py-3">
          <p
            role="status"
            className={
              tooMany
                ? 'text-sm text-danger'
                : 'min-w-0 text-sm text-muted-foreground sm:whitespace-nowrap'
            }
          >
            {tooMany
              ? m.media_room_for({ count: counted(max) })
              : selected.length > 0
                ? m.media_selected({ count: counted(selected.length) })
                : m.media_none_selected()}
          </p>
          <div className="mr-auto flex min-w-0 items-center gap-1.5 overflow-hidden max-sm:[&>*]:hidden">
            {/* They can be in other folders than the one on screen. */}
            {selected.slice(-MAX_SHOWN).map((id) => (
              <img
                key={id}
                src={`${imageUrl(id)}?size=thumb`}
                alt=""
                className="size-8 shrink-0 rounded-sm border border-border bg-muted object-cover"
              />
            ))}
          </div>
          <DialogClose className="shrink-0">{m.cancel()}</DialogClose>
          <Button
            variant="primary"
            className="shrink-0"
            disabled={selected.length === 0 || tooMany}
            onClick={() => {
              onPick(selected)
              onClose()
            }}
          >
            {max === 1 ? m.media_use_image() : m.media_add_images()}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
