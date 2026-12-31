import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { useState } from 'react'

import { FormDialog } from '../../../components/form-dialog'
import { TextField } from '../../../components/form-fields'
import { toast } from '../../../components/toaster'
import { pagesResource } from '../../../features/website/api'
import { newPage, pageStarts } from '../../../features/website/model'
import type { PageStart } from '../../../features/website/model'
import { ApiError } from '../../../lib/api/errors'
import { m } from '../../../lib/text'
import { BlockPicture } from './website-block-picture'

const labels: Record<PageStart, { label: string; hint: string }> = {
  blank: { label: m.website_start_blank(), hint: m.website_start_blank_hint() },
  article: { label: m.website_block_article(), hint: m.website_start_article_hint() },
  about: { label: m.website_start_about(), hint: m.website_start_about_hint() },
  landing: { label: m.website_start_landing(), hint: m.website_start_landing_hint() },
}

/** Asks what the page is called and which blocks it starts with, and opens it. */
export function NewPageDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const create = useMutation(pagesResource.mutations.create())
  const [title, setTitle] = useState('')
  const [start, setStart] = useState<PageStart>('blank')
  const [tried, setTried] = useState(false)
  const missing = tried && title.trim() === '' ? m.website_enter_page_title() : undefined
  const refused = create.error instanceof ApiError ? create.error.fieldErrors.title : undefined
  return (
    <FormDialog
      title={m.website_add_page()}
      submitLabel={m.website_create_page()}
      pending={create.isPending}
      error={refused ? null : create.error}
      onSubmit={(event) => {
        event.preventDefault()
        setTried(true)
        if (title.trim() === '') return
        create.mutate(newPage(title.trim(), start), {
          onSuccess: ({ id }) => {
            onClose()
            toast.success(m.website_page_created())
            void navigate({ to: '/website/pages/$pageId', params: { pageId: id } })
          },
        })
      }}
      onClose={onClose}
    >
      <TextField
        label={m.website_page_name()}
        placeholder={m.website_page_name_example()}
        error={missing ?? refused}
        value={title}
        maxLength={100}
        autoComplete="off"
        onChange={({ target }) => setTitle(target.value)}
      />
      <div className="grid gap-1.5">
        <span aria-hidden="true" className="text-sm font-medium">
          {m.website_page_start()}
        </span>
        <RadioGroup<PageStart>
          aria-label={m.website_page_start()}
          value={start}
          onValueChange={(next) => next && setStart(next)}
          className="grid gap-2"
        >
          {(Object.keys(labels) as Array<PageStart>).map((value) => (
            <label
              key={value}
              htmlFor={`start-${value}`}
              className="flex cursor-pointer items-center gap-3 rounded-md border border-border-strong bg-surface p-2.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-data-checked:border-primary has-data-checked:bg-primary-subtle"
            >
              <Radio id={`start-${value}`} value={value} className="sr-only">
                <RadioIndicator />
              </Radio>
              <span aria-hidden="true" className="grid w-12 shrink-0 gap-0.5">
                {pageStarts[value].blocks.map((type, index) => (
                  <BlockPicture
                    // The same kind can be there twice.
                    key={index}
                    type={type}
                    className="w-full rounded-xs border border-border-strong"
                  />
                ))}
                {pageStarts[value].blocks.length === 0 && (
                  <span className="h-14 rounded-xs border border-dashed border-border-strong" />
                )}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{labels[value].label}</span>
                <span className="block text-muted-foreground">{labels[value].hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </div>
    </FormDialog>
  )
}
