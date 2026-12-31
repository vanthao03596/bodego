import { useRef } from 'react'
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'

import { Button } from '../../../components/button'
import { ErrorText } from '../../../components/form-fields'
import { ChevronRightIcon, PlusIcon } from '../../../components/icons'
import { Grip, Sortable } from '../../../components/sortable'
import { Badge } from '../../../components/ui'
import type { BlockEditor } from '../../../features/website/editor'
import type { BlockForm, Problem } from '../../../features/website/model'
import { m } from '../../../lib/text'
import { cn } from '../../../lib/utils'

/** What the settings of every kind of block need. */
export interface SettingsProps {
  block: BlockForm
  editor: Pick<BlockEditor, 'setBlock' | 'setBanner' | 'setItem'>
  /** What is wrong with this block. */
  problems: ReadonlyArray<Problem>
  /** Saving has to wait until it's `false` again. */
  onUploading: (uploading: boolean) => void
  readOnly: boolean
}

/** Which banner, question or review is open. The preview shows that one. */
export interface OpenPart {
  open: number | null
  onOpen: (id: number | null) => void
}

/** What a part looks like while it's closed. */
interface PartLook {
  title: string
  note: string
  /** The size of the image comes from its box. */
  image?: ReactNode
  hidden?: boolean
}

interface PartListProps<T> extends OpenPart, Pick<SettingsProps, 'problems' | 'readOnly'> {
  parts: ReadonlyArray<T>
  onPartsChange: (parts: Array<T>) => void
  look: (part: T) => PartLook
  /** What to call the list for who can't see it. */
  label: string
  most: number
  addLabel: string
  onNew: () => T
  /** Said when there is none at all. */
  error?: string
  /** The fields of the one that is open. */
  children: (part: T, onRemove: () => void) => ReactNode
}

/** The banners, questions or reviews of a block, in order. One of them is open at a time. */
export function PartList<T extends { id: number }>({
  parts,
  onPartsChange,
  look,
  label,
  most,
  addLabel,
  onNew,
  error,
  open,
  onOpen,
  problems,
  readOnly,
  children,
}: PartListProps<T>) {
  const add = useRef<HTMLButtonElement>(null)
  const added = useRef<number>(null)
  const movable = !readOnly && parts.length > 1
  const remove = (part: T) => {
    flushSync(() => {
      onPartsChange(parts.filter(({ id }) => id !== part.id))
      onOpen(null)
    })
    add.current?.focus()
  }
  // Whoever adds one goes on in its first field.
  const start = (fields: HTMLElement | null) => {
    if (!fields || added.current !== open) return
    added.current = null
    fields.scrollIntoView({ block: 'nearest' })
    fields.querySelector<HTMLElement>('input, textarea, button')?.focus()
  }
  return (
    <>
      <Sortable
        label={label}
        items={parts}
        itemKey={({ id }) => String(id)}
        itemLabel={(part) => look(part).title}
        onReorder={onPartsChange}
        disabled={!movable}
        className="grid grid-cols-[minmax(0,1fr)] gap-2 empty:hidden"
        itemClassName="rounded-md border border-border-strong"
      >
        {(part) => (
          <>
            <PartRow
              {...look(part)}
              movable={movable}
              incomplete={problems.some((one) => one.part === part.id)}
              open={part.id === open}
              onOpenChange={(opened) => onOpen(opened ? part.id : null)}
            />
            {part.id === open && (
              <div
                ref={start}
                className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t border-border-strong p-3"
              >
                {children(part, () => remove(part))}
              </div>
            )}
          </>
        )}
      </Sortable>
      <ErrorText>{error}</ErrorText>
      {!readOnly && (
        <Button
          ref={add}
          className="justify-self-start"
          disabled={parts.length >= most}
          onClick={() => {
            const part = onNew()
            added.current = part.id
            onPartsChange([...parts, part])
            onOpen(part.id)
          }}
        >
          <PlusIcon />
          {addLabel}
        </Button>
      )}
    </>
  )
}

function PartRow({
  title,
  note,
  image,
  hidden = false,
  movable,
  incomplete,
  open,
  onOpenChange,
}: PartLook & {
  movable: boolean
  incomplete: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <div className="flex items-center gap-1 p-1.5">
      {movable && <Grip label={m.drag_name({ name: title })} className="shrink-0" />}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 rounded-sm p-1 text-start',
          !movable && !image && 'pl-2',
        )}
      >
        {image && <span className={cn('contents', hidden && '*:opacity-50')}>{image}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{note}</span>
        </span>
        {incomplete && <Badge tone="red">{m.website_incomplete()}</Badge>}
        {hidden && <Badge>{m.website_hidden()}</Badge>}
        <ChevronRightIcon
          className={cn(
            'size-4 shrink-0 transition-[rotate] motion-reduce:transition-none',
            open ? '-rotate-90' : 'rotate-90',
          )}
        />
      </button>
    </div>
  )
}
