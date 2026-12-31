import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '../../../components/button'
import { DataTable } from '../../../components/data-table'
import { MoreIcon, PlusIcon } from '../../../components/icons'
import { RowLink } from '../../../components/links'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../../components/menu'
import { toast } from '../../../components/toaster'
import { Badge, EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allPagesQuery, copyPage, websiteSettingsQuery } from '../../../features/website/api'
import {
  MAX_PAGES,
  pagePath,
  pageStateLabels,
  pageStateOf,
  turnsAt,
  untilTurn,
} from '../../../features/website/model'
import type { PageRow, PageState } from '../../../features/website/model'
import { useCan } from '../../../lib/auth/auth'
import { counted, formatDateTime } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'
import { errorMessage } from '../../../lib/utils'
import { NewPageDialog } from '../-components/website-new-page'
import { DeletePageDialog, HidePageDialog } from '../-components/website-page-dialogs'

export const Route = createFileRoute('/_app/website_/pages')({
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      loadQuery(queryClient, allPagesQuery),
      loadQuery(queryClient, websiteSettingsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.website_pages()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: PagesPage,
})

const stateTones: Record<PageState, 'green' | 'gray' | 'amber'> = {
  visible: 'green',
  hidden: 'gray',
  new: 'amber',
}

/** The pages of the shop's own. Each opens in the same editor as the home page. */
function PagesPage() {
  const { data } = useSuspenseQuery({
    ...allPagesQuery,
    // The page that changes by itself next.
    refetchInterval: ({ state }) =>
      Math.min(...(state.data?.items ?? []).map(({ schedule }) => untilTurn(schedule) || Infinity)),
  })
  const { webUrl } = useSuspenseQuery(websiteSettingsQuery).data
  const canEdit = useCan('settings.edit')
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState<{ about: 'hide' | 'delete'; page: PageRow } | null>(null)
  const full = data.total >= MAX_PAGES
  const add = canEdit && (
    <Button variant="primary" disabled={full} onClick={() => setAdding(true)}>
      <PlusIcon />
      {m.website_add_page()}
    </Button>
  )
  const close = () => setAsking(null)
  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={m.website_pages()}
        description={
          full ? m.website_most_pages({ max: counted(MAX_PAGES) }) : m.website_pages_about()
        }
        actions={data.items.length > 0 && add}
      />
      {data.items.length === 0 ? (
        <EmptyState
          title={m.website_no_pages()}
          description={m.website_no_pages_hint()}
          action={add || undefined}
        />
      ) : (
        <DataTable
          caption={m.website_pages()}
          rows={data.items}
          rowKey={({ id }) => id}
          columns={[
            {
              id: 'title',
              header: m.website_page_name(),
              className: 'min-w-48',
              cell: ({ id, title }) => (
                <RowLink
                  to="/website/pages/$pageId"
                  params={{ pageId: id }}
                  className="wrap-anywhere"
                >
                  {title}
                </RowLink>
              ),
            },
            {
              id: 'handle',
              phone: 'plain',
              header: m.address_on_website(),
              className: 'min-w-48 text-muted-foreground',
              cell: ({ handle, visible }) =>
                visible && webUrl ? (
                  <a
                    href={new URL(pagePath(handle), webUrl).href}
                    target="_blank"
                    rel="noreferrer"
                    className="wrap-anywhere hover:underline"
                  >
                    {pagePath(handle)}
                  </a>
                ) : (
                  <span className="wrap-anywhere">{pagePath(handle)}</span>
                ),
            },
            {
              id: 'state',
              phone: 'plain',
              header: m.website_page_state(),
              cell: (page) => {
                const state = pageStateOf(page)
                return (
                  <span className="inline-flex flex-wrap gap-1.5">
                    <Badge tone={stateTones[state]}>{pageStateLabels[state]}</Badge>
                    {page.schedule && (
                      <Badge tone="blue">
                        {page.schedule.running
                          ? m.website_page_until({ time: formatDateTime(turnsAt(page.schedule)) })
                          : m.website_page_scheduled({
                              time: formatDateTime(turnsAt(page.schedule)),
                            })}
                      </Badge>
                    )}
                    {page.draft && state !== 'new' && (
                      <Badge tone="blue">{m.website_has_draft()}</Badge>
                    )}
                    {state === 'visible' && (page.policy !== '' || page.inFooter) && (
                      <Badge>
                        {page.policy === '' ? m.website_page_in_footer() : m.website_policy_page()}
                      </Badge>
                    )}
                  </span>
                )
              },
            },
            ...(canEdit
              ? [
                  {
                    id: 'actions',
                    phone: 'aside' as const,
                    header: <span className="sr-only">{m.actions()}</span>,
                    align: 'right' as const,
                    cell: (page: PageRow) => (
                      <PageMenu
                        page={page}
                        full={full}
                        onAsk={(about) => setAsking({ about, page })}
                      />
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}
      {adding && <NewPageDialog webUrl={webUrl} onClose={() => setAdding(false)} />}
      {asking?.about === 'hide' && <HidePageDialog page={asking.page} onClose={close} />}
      {asking?.about === 'delete' && <DeletePageDialog page={asking.page} onClose={close} />}
    </div>
  )
}

function PageMenu({
  page: { id, title, visible },
  full,
  onAsk,
}: {
  page: PageRow
  full: boolean
  onAsk: (about: 'hide' | 'delete') => void
}) {
  const navigate = useNavigate()
  const copy = useMutation(copyPage)
  return (
    <Menu>
      <MenuTrigger variant="ghost" size="sm" aria-label={m.actions_for({ name: title })}>
        <MoreIcon />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem
          onSelect={() => void navigate({ to: '/website/pages/$pageId', params: { pageId: id } })}
        >
          {m.edit()}
        </MenuItem>
        <MenuItem
          disabled={full || copy.isPending}
          onSelect={() =>
            copy.mutate(id, {
              onSuccess: () => toast.success(m.website_copied({ name: title })),
              onError: (error) => toast.error(m.couldnt_save({ error: errorMessage(error) })),
            })
          }
        >
          {m.roles_duplicate()}
        </MenuItem>
        {visible && <MenuItem onSelect={() => onAsk('hide')}>{m.website_hide_page()}</MenuItem>}
        <MenuSeparator />
        <MenuItem onSelect={() => onAsk('delete')} className="text-danger">
          {m.website_delete_page()}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
