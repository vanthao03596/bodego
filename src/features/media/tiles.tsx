import type { Virtualizer } from '@ui-sdk/core'
import { memo, useCallback } from 'react'
import type { SyntheticEvent } from 'react'

import { Button } from '../../components/button'
import { CheckIcon, MoreIcon } from '../../components/icons'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { imageUrl } from '../products/model'
import type { Look } from './look'
import { formatPixels, formatSize, nameOf } from './model'
import type { Folder, MediaImage } from './model'
import { parts } from './parts'
import { PADDING } from './use-rows'

interface RowProps {
  virtual: Virtualizer
  index: number
  start: number
  look: Look
  columns: number
  /** The place of the first one among all images. */
  first: number
  total: number
  /** Undefined until it's loaded. */
  images: ReadonlyArray<MediaImage | undefined>
  folders: ReadonlyArray<Folder>
  /** For choosing images rather than managing them. */
  picking: boolean
}

const same = (a: RowProps, b: RowProps) =>
  (Object.keys(a) as Array<keyof RowProps>).every(
    (key) => key === 'images' || Object.is(a[key], b[key]),
  ) &&
  a.images.length === b.images.length &&
  a.images.every((image, index) => image === b.images[index])

const grids = { large: 'grid gap-x-3 pb-4', small: 'grid gap-x-2 pb-3', list: '' }

/** One row of the images. Only those near the screen are there. */
export const ImageRow = memo(function ImageRow({
  virtual,
  index,
  start,
  look,
  columns,
  first,
  total,
  images,
  folders,
  picking,
}: RowProps) {
  const measure = useCallback(
    (el: HTMLDivElement | null) => virtual.measure(index, el),
    [virtual, index],
  )
  return (
    <div
      ref={measure}
      role="presentation"
      // The space between the images belongs to the list, to draw a rectangle from.
      className={cn('pointer-events-none absolute inset-x-4', grids[look])}
      style={{
        top: start + PADDING,
        gridTemplateColumns: look === 'list' ? undefined : `repeat(${columns}, minmax(0, 1fr))`,
      }}
    >
      {images.map((image, at) => {
        const place = { index: first + at, total }
        if (!image) return <Placeholder key={place.index} look={look} />
        return look === 'list' ? (
          <Line key={image.id} image={image} folders={folders} picking={picking} {...place} />
        ) : (
          <Tile
            key={image.id}
            image={image}
            picking={picking}
            small={look === 'small'}
            {...place}
          />
        )
      })}
    </div>
  )
}, same)

/** As large as an image that is still on its way. */
const Placeholder = ({ look }: { look: Look }) =>
  look === 'list' ? (
    <div className="flex h-[3.3125rem] items-center gap-3 border-b border-divider pl-10">
      <span className="size-10 rounded-sm bg-muted" />
      <span className="h-3 w-40 rounded-sm bg-muted" />
    </div>
  ) : (
    <div className="grid content-start gap-1.5">
      <span className="aspect-square rounded-md bg-muted" />
      <span className={cn('h-4', look === 'large' && 'h-9')} />
    </div>
  )

/** The box in the corner. It selects without letting go of the others. */
const Mark = ({ className }: { className?: string }) => (
  <span
    data-mark
    aria-hidden="true"
    className={cn('grid size-8 place-items-center pointer-coarse:size-touch', className)}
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
  'group/file pointer-events-auto outline-none data-carried:opacity-40 [&:focus-visible_[data-frame]]:outline-2 [&:focus-visible_[data-frame]]:outline-offset-2'

interface FileProps {
  image: MediaImage
  picking: boolean
  index: number
  total: number
}

const about = ({ image, index, total }: FileProps) => ({
  value: image.id,
  'data-file': image.id,
  'data-index': index,
  'aria-label': nameOf(image),
  // Only a few of them are in the page.
  'aria-setsize': total,
  'aria-posinset': index + 1,
})

function Tile({ small, ...props }: FileProps & { small: boolean }) {
  const { image, picking } = props
  return (
    <parts.File {...about(props)} className={cn(fileLook, 'grid min-w-0 content-start gap-1.5')}>
      <span
        data-frame
        className="relative block rounded-md outline-ring transition-shadow group-data-lassoed/file:ring-2 group-data-lassoed/file:ring-primary group-data-selected/file:ring-2 group-data-selected/file:ring-primary"
      >
        <span data-picture className={cn(pictureLook, 'rounded-md')}>
          <img
            src={`${imageUrl(image.id)}?size=preview`}
            alt=""
            decoding="async"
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
        <span
          className={cn('block truncate', small ? 'text-xs' : 'text-sm', !image.name && 'italic')}
          title={nameOf(image)}
        >
          {nameOf(image)}
        </span>
        {!small && (
          <span className="block truncate text-xs text-muted-foreground tabular-nums">
            {[formatPixels(image), image.uses > 0 && m.media_in_use()].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
    </parts.File>
  )
}

function Line({ folders, ...props }: FileProps & { folders: ReadonlyArray<Folder> }) {
  const { image, picking } = props
  const folder = folders.find(({ id }) => id === image.folderId)
  return (
    <parts.File
      {...about(props)}
      className={cn(
        fileLook,
        'grid h-[3.3125rem] grid-cols-[2rem_2.75rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 border-b border-divider text-sm hover:bg-muted data-lassoed:bg-primary-subtle data-selected:bg-primary-subtle @2xl/files:grid-cols-[2rem_2.75rem_minmax(0,2fr)_minmax(0,1fr)_7rem_5rem_6rem_2rem]',
      )}
    >
      <Mark />
      <span data-picture data-frame className={cn(pictureLook, 'size-10 rounded-sm outline-ring')}>
        <img
          src={`${imageUrl(image.id)}?size=thumb`}
          alt=""
          decoding="async"
          draggable={false}
          className="size-full rounded-sm border border-border bg-muted object-contain"
        />
      </span>
      <span className={cn('truncate pl-1 font-medium', !image.name && 'italic')}>
        {nameOf(image)}
      </span>
      <span className="hidden truncate text-muted-foreground @2xl/files:block">
        {folder?.name ?? '–'}
      </span>
      <span className="hidden text-right text-muted-foreground tabular-nums @2xl/files:block">
        {formatPixels(image)}
      </span>
      <span className="text-right text-muted-foreground tabular-nums">
        {formatSize(image.size)}
      </span>
      <span className="hidden pr-2 text-right text-muted-foreground @2xl/files:block">
        {image.uses > 0 ? m.media_in_use() : m.media_not_in_use()}
      </span>
      {!picking && <More className="border-transparent bg-transparent" />}
    </parts.File>
  )
}
