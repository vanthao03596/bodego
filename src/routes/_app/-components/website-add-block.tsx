import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'

import { blockTypeHints, blockTypeLabels, blockTypes } from '../../../features/website/model'
import type { BlockType } from '../../../features/website/model'
import { m } from '../../../lib/text'
import { BlockPicture } from './website-block-picture'

/** Asks which kind of block to add. */
export function AddBlockDialog({
  onPick,
  onClose,
}: {
  onPick: (type: BlockType) => void
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 lg:max-w-5xl">
        <DialogTitle className="border-b border-border px-card py-3.5">
          {m.website_add_block()}
        </DialogTitle>
        <ul className="grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-y-auto p-4 sm:grid-cols-3 sm:p-card lg:grid-cols-4">
          {blockTypes.map((type) => (
            <li key={type} className="grid">
              <button
                type="button"
                onClick={() => onPick(type)}
                className="grid content-start gap-2 rounded-lg border border-border-strong p-2 text-start hover:border-primary hover:bg-primary-subtle"
              >
                <BlockPicture type={type} className="w-full rounded-md" />
                <span className="px-1 pb-1">
                  <span className="block text-sm font-medium">{blockTypeLabels[type]}</span>
                  <span className="block text-xs text-muted-foreground">
                    {blockTypeHints[type]}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <footer className="flex justify-end border-t border-border px-4 py-3">
          <DialogClose>{m.cancel()}</DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
