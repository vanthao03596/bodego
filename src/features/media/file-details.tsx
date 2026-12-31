import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { useState } from 'react'

import { Button } from '../../components/button'
import { TextField } from '../../components/form-fields'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  GlobeIcon,
  ProductsIcon,
  TrashIcon,
} from '../../components/icons'
import { buttonLook } from '../../components/styles'
import { toast } from '../../components/toaster'
import { Skeleton } from '../../components/ui'
import { counted, formatCount, formatDateTime } from '../../lib/format'
import { m } from '../../lib/text'
import { cn, errorMessage } from '../../lib/utils'
import { imageUrl } from '../products/model'
import type { Action } from './actions'
import { imageQuery, renameImage } from './api'
import { CropIcon, FolderIcon, LinkIcon, SwapIcon } from './icons'
import { formatPixels, formatSize, nameOf, pathTo, typeName } from './model'
import type { Folder, MediaImage, MediaUse } from './model'

interface FileDetailsProps {
  image: MediaImage
  folders: ReadonlyArray<Folder>
  canEdit: boolean
  onAct: (action: Action) => void
  /** Without the picture, where it's shown large already. */
  plain?: boolean
}

export function FileDetails({ image, folders, canEdit, onAct, plain = false }: FileDetailsProps) {
  const { data } = useQuery(imageQuery(image.id))
  const [name, setName] = useState(image.name)
  const rename = useMutation(renameImage())
  const save = () => {
    const next = name.trim()
    if (!next || next === image.name) return setName(image.name)
    rename.mutate(
      { id: image.id, name: next },
      {
        onError: (error) => {
          setName(image.name)
          toast.error(errorMessage(error))
        },
      },
    )
  }
  const folder =
    image.folderId === null
      ? m.media_in_no_folder()
      : pathTo(folders, image.folderId)
          .map((one) => one.name)
          .join(' / ')
  const facts = [
    [m.media_dimensions(), image.width > 0 ? `${formatPixels(image)} px` : '–'],
    [m.media_file_size(), `${formatSize(image.size)}, ${typeName(image.contentType)}`],
    [
      m.media_uploaded(),
      [formatDateTime(image.createdAt), data?.createdBy].filter(Boolean).join(', '),
    ],
  ]
  return (
    <div className="grid content-start gap-5 p-card">
      {!plain && (
        <Button
          aria-label={m.media_view_large()}
          onClick={() => onAct('show')}
          className="aspect-4/3 h-auto w-full overflow-hidden border-border bg-muted p-0"
        >
          <img
            src={`${imageUrl(image.id)}?size=preview`}
            alt=""
            className="size-full object-contain"
          />
        </Button>
      )}
      {canEdit ? (
        <TextField
          label={m.media_name()}
          value={name}
          maxLength={200}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
      ) : (
        !plain && <p className="font-medium break-words">{nameOf(image)}</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {canEdit && (
          <>
            <Button onClick={() => onAct('crop')}>
              <CropIcon />
              {m.media_crop_and_turn()}
            </Button>
            <Button onClick={() => onAct('replace')}>
              <SwapIcon />
              {m.media_replace()}
            </Button>
          </>
        )}
        <Button onClick={() => onAct('copy')}>
          <LinkIcon />
          {m.media_link()}
        </Button>
        <Button onClick={() => onAct('download')}>
          <DownloadIcon />
          {m.media_download()}
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
        <dt className="self-center text-muted-foreground">{m.media_folder()}</dt>
        <dd className="flex min-w-0 justify-end">
          {canEdit ? (
            <Button
              variant="ghost"
              size="sm"
              className="flush-r min-w-0"
              onClick={() => onAct('move')}
            >
              <FolderIcon />
              <span className="truncate">{folder}</span>
            </Button>
          ) : (
            <span className="truncate">{folder}</span>
          )}
        </dd>
      </dl>
      <section className="grid gap-2 border-t border-divider pt-4 text-sm">
        <h3 className="font-medium">{m.media_used_in()}</h3>
        {image.uses === 0 ? (
          <>
            <p className="text-muted-foreground">{m.media_used_nowhere()}</p>
            {canEdit && (
              <Button
                variant="danger"
                className="justify-self-start"
                onClick={() => onAct('remove')}
              >
                <TrashIcon />
                {m.media_delete_image()}
              </Button>
            )}
          </>
        ) : (
          <>
            {data ? (
              <UseList uses={data.usedBy} total={data.uses} />
            ) : (
              <Skeleton className="h-5 w-40" />
            )}
            {canEdit && <p className="text-muted-foreground">{m.media_take_out_first()}</p>}
          </>
        )}
      </section>
    </div>
  )
}

function websitePlace({ kind, title }: MediaUse) {
  if (kind === 'logo') return m.media_logo_of_website()
  if (kind === 'draft') return m.media_draft_of_website()
  if (kind === 'schedule') return m.media_schedule_of_website()
  if (kind === 'block') {
    return title ? m.media_block_of_website({ title }) : m.media_block_without_title()
  }
  return title ? m.media_banner_of_website({ title }) : m.media_banner_without_title()
}

/** Each place once, with a link to it. */
export function UseList({ uses, total }: { uses: ReadonlyArray<MediaUse>; total: number }) {
  // Nobody has to see the website twice, for a banner on a computer and on a phone.
  const places = new Map(uses.map((use) => [`${use.kind} ${use.id} ${use.title}`, use]))
  const look = 'flex items-start gap-2 text-link hover:underline'
  return (
    <ul className="-m-1 grid max-h-52 gap-1.5 overflow-y-auto p-1 text-sm wrap-anywhere">
      {[...places].map(([key, use]) => (
        <li key={key}>
          {use.kind === 'product' || use.kind === 'description' ? (
            <Link to="/products/$productId" params={{ productId: use.id }} className={look}>
              <ProductsIcon className="mt-0.5 size-4 shrink-0" />
              {use.kind === 'product' ? use.title : m.media_description_of({ title: use.title })}
            </Link>
          ) : use.kind === 'page' ? (
            <Link to="/website/pages/$pageId" params={{ pageId: use.id }} className={look}>
              <GlobeIcon className="mt-0.5 size-4 shrink-0" />
              {m.media_page_of_website({ title: use.title })}
            </Link>
          ) : (
            <Link to="/website" className={look}>
              <GlobeIcon className="mt-0.5 size-4 shrink-0" />
              {websitePlace(use)}
            </Link>
          )}
        </li>
      ))}
      {total > uses.length && (
        <li className="text-muted-foreground">
          {m.media_more_places({ count: counted(total - uses.length) })}
        </li>
      )}
    </ul>
  )
}

/** The picture as large as the screen allows, with the details beside it. */
export function FileDialog({
  image,
  index,
  total,
  onStep,
  onClose,
  ...details
}: Omit<FileDetailsProps, 'plain'> & {
  /** Its place among the images on screen, or -1. */
  index: number
  total: number
  onStep: (to: number) => void
  onClose: () => void
}) {
  const steps = [
    { label: m.media_previous(), to: index - 1, icon: <ChevronLeftIcon />, look: 'left-3' },
    { label: m.media_next(), to: index + 1, icon: <ChevronRightIcon />, look: 'right-3' },
  ].map((step) => ({ ...step, possible: index >= 0 && step.to >= 0 && step.to < total }))
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent
        container={document.body}
        onKeyDown={(event) => {
          if (event.target instanceof HTMLInputElement) return
          const step = steps[['ArrowLeft', 'ArrowRight'].indexOf(event.key)]
          if (step?.possible) onStep(step.to)
        }}
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0"
      >
        <header className="flex items-center gap-3 border-b border-border py-2 pr-2 pl-5">
          <DialogTitle className="min-w-0 flex-1 truncate">{nameOf(image)}</DialogTitle>
          {index >= 0 && (
            <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              {formatCount(index + 1)} / {formatCount(total)}
            </span>
          )}
          <DialogClose aria-label={m.close()} {...buttonLook({ variant: 'ghost', size: 'sm' })}>
            <CloseIcon />
          </DialogClose>
        </header>
        <div className="grid min-h-0 flex-1 auto-rows-max overflow-y-auto md:auto-rows-auto md:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="relative grid min-h-64 place-items-center bg-muted p-4 md:min-h-[32rem]">
            <img
              key={image.id}
              src={imageUrl(image.id)}
              alt={nameOf(image)}
              className="max-h-[min(45dvh,20rem)] max-w-full rounded-sm object-contain md:max-h-[min(70dvh,38rem)]"
            />
            {steps.map(({ label, to, icon, look, possible }) => (
              <Button
                key={label}
                aria-label={label}
                disabled={!possible}
                onClick={() => onStep(to)}
                className={cn('absolute! top-1/2 -mt-4 bg-surface', look)}
              >
                {icon}
              </Button>
            ))}
          </div>
          <div className="border-border max-md:border-t md:border-l">
            <FileDetails key={image.id} image={image} plain {...details} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
