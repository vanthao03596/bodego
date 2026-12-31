import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { useMemo, useState } from 'react'

import { FormDialog } from '../../../components/form-dialog'
import { TextField } from '../../../components/form-fields'
import { toast } from '../../../components/toaster'
import { Spinner } from '../../../components/ui'
import { liveLookQuery } from '../../../features/website/api'
import { toPreviewBlock, toPreviewLook } from '../../../features/website/model'
import {
  pageStartLabels,
  pageStarts,
  startPage,
  templateOf,
  templateShopQuery,
  templateTitle,
} from '../../../features/website/templates'
import type { PageStart } from '../../../features/website/templates'
import { ApiError } from '../../../lib/api/errors'
import { m } from '../../../lib/text'
import { useIsPhone } from '../../../lib/use-is-phone'
import { cn, errorMessage } from '../../../lib/utils'
import { WebsitePreview } from './website-preview'

/** Asks what the page is called and what it starts with, and opens it. */
export function NewPageDialog({ webUrl, onClose }: { webUrl: string; onClose: () => void }) {
  const navigate = useNavigate()
  const create = useMutation(startPage)
  /** Null: it's called what its template is called. */
  const [name, setName] = useState<string | null>(null)
  const [start, setStart] = useState<PageStart>('blank')
  const [tried, setTried] = useState(false)
  const title = name ?? templateTitle(start)
  const missing = tried && title.trim() === '' ? m.website_enter_page_title() : undefined
  const refused = create.error instanceof ApiError ? create.error.fieldErrors.title : undefined
  const phone = useIsPhone()
  // There's no room for it on a phone, and nothing to show without a website.
  const looks = !phone && webUrl !== ''
  return (
    <FormDialog
      title={m.website_add_page()}
      submitLabel={m.website_create_page()}
      wide={looks && 'table'}
      pending={create.isPending}
      error={refused ? null : create.error}
      onSubmit={(event) => {
        event.preventDefault()
        setTried(true)
        if (title.trim() === '') return
        create.mutate(
          { title: title.trim(), start },
          {
            onSuccess: ({ id }) => {
              onClose()
              // On a phone it would be over the button that says what to do next.
              if (!phone) toast.success(m.website_page_created())
              void navigate({ to: '/website/pages/$pageId', params: { pageId: id } })
            },
          },
        )
      }}
      onClose={onClose}
    >
      <div
        className={cn(
          'min-h-72',
          looks && 'grid h-[min(37rem,100dvh-13rem)] grid-cols-[19rem_minmax(0,1fr)] gap-5',
        )}
      >
        <div className="flex min-h-0 flex-col gap-4">
          <TextField
            label={m.website_page_name()}
            placeholder={m.website_page_name_example()}
            error={missing ?? refused}
            value={title}
            maxLength={100}
            autoComplete="off"
            onChange={({ target }) => setName(target.value)}
          />
          <div className="flex min-h-0 flex-col gap-1.5">
            <span aria-hidden="true" className="text-sm font-medium">
              {m.website_page_start()}
            </span>
            <RadioGroup<PageStart>
              aria-label={m.website_page_start()}
              value={start}
              onValueChange={(next) => next && setStart(next)}
              // Room for the outline of the one that has the focus.
              className={cn('grid gap-1.5', looks && 'relative -m-1 min-h-0 overflow-y-auto p-1')}
            >
              {pageStarts.map((value) => (
                <label
                  key={value}
                  htmlFor={`start-${value}`}
                  className="cursor-pointer rounded-md border border-border-strong bg-surface px-3 py-2 text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-data-checked:border-primary has-data-checked:bg-primary-subtle"
                >
                  <Radio id={`start-${value}`} value={value} className="sr-only">
                    <RadioIndicator />
                  </Radio>
                  <span>
                    <span className="block font-medium">{pageStartLabels[value].label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {pageStartLabels[value].hint}
                    </span>
                  </span>
                </label>
              ))}
            </RadioGroup>
          </div>
          <p className="text-xs text-muted-foreground">{m.website_start_facts()}</p>
        </div>
        {looks && <TemplatePreview webUrl={webUrl} start={start} title={title.trim()} />}
      </div>
    </FormDialog>
  )
}

/** The page as customers would see it, with the look of the shop. */
function TemplatePreview({
  webUrl,
  start,
  title,
}: {
  webUrl: string
  start: PageStart
  title: string
}) {
  const { data: live, error: noLook } = useQuery(liveLookQuery)
  const { data: shop, error: noShop } = useQuery(templateShopQuery())
  const error = noLook ?? noShop
  const look = useMemo(() => live && toPreviewLook(live), [live])
  const page = useMemo(() => shop && templateOf(start, shop), [start, shop])
  const blocks = useMemo(() => page?.blocks.map(toPreviewBlock) ?? [], [page])
  return (
    <div className="relative overflow-hidden rounded-lg border border-border bg-canvas">
      <div className="absolute inset-0">
        {look && page ? (
          <WebsitePreview
            webUrl={webUrl}
            device="computer"
            look={look}
            title={page.showTitle ? title || m.website_page_name() : null}
            blocks={blocks}
            chosen={null}
            over={null}
            slide={0}
            scrolls={0}
            canAdd={false}
            still
            // Its links would be between the templates and the buttons for who uses the keyboard.
            tabIndex={-1}
            onMessage={() => undefined}
          />
        ) : (
          <div role="status" className="grid size-full place-items-center p-6 text-sm">
            {error ? errorMessage(error) : <Spinner className="size-5 text-muted-foreground" />}
          </div>
        )}
      </div>
    </div>
  )
}
