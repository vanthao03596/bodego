import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'

import { FullScreenMessage } from '../../../../components/boundaries'
import { ButtonLink } from '../../../../components/links'
import { MenuItem, MenuSeparator } from '../../../../components/menu'
import { pageTitle } from '../../../../config/app'
import {
  liveLookQuery,
  loadScheduled,
  pageApi,
  pagesResource,
  scheduledSearch,
} from '../../../../features/website/api'
import {
  blanksOf,
  checkPage,
  onlyScheduled,
  pagePath,
  pageStateLabels,
  pageStateOf,
  toPreviewLook,
  untilTurn,
} from '../../../../features/website/model'
import type { PageForm } from '../../../../features/website/model'
import { useCan } from '../../../../lib/auth/auth'
import { loadQuery } from '../../../../lib/route-loading'
import { idParam } from '../../../../lib/routing'
import { m } from '../../../../lib/text'
import { PageOrScheduled } from '../../-components/website-editor'
import { WebsiteError, WebsiteSkeleton } from '../../-components/website-skeleton'
import { PageDetailsSettings } from '../../-components/website-page-details'
import { DeletePageDialog, HidePageDialog } from '../../-components/website-page-dialogs'

export const Route = createFileRoute('/_app/website_/pages_/$pageId')({
  staticData: { wholeScreen: true },
  params: idParam('pageId'),
  validateSearch: scheduledSearch,
  loaderDeps: ({ search }) => search,
  context: ({ params }) => ({ recordQuery: pagesResource.queries.detail(params.pageId) }),
  loader: async ({
    context: { queryClient, recordQuery },
    params,
    deps: { scheduled = false },
  }) => {
    const [page] = await Promise.all([
      loadQuery(queryClient, recordQuery),
      loadQuery(queryClient, liveLookQuery),
    ])
    // There is nothing else of a page that customers have never seen.
    const wanted = scheduled || onlyScheduled(page)
    const opens = await loadScheduled(queryClient, pageApi(page.id), page, wanted)
    if (scheduled !== opens) {
      const to = '/website/pages/$pageId'
      throw redirect({ to, params, search: { scheduled: opens || undefined }, replace: true })
    }
    return page
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.title || m.website_pages(), m.website()) }],
  }),
  pendingComponent: () => <WebsiteSkeleton />,
  notFoundComponent: () => (
    <FullScreenMessage
      title={m.website_page_not_found()}
      description={m.website_page_not_found_hint()}
      action={<ButtonLink to="/website/pages">{m.website_pages()}</ButtonLink>}
    />
  ),
  errorComponent: WebsiteError,
  component: OwnPageEditor,
})

/** Above the blocks, unless the page has it turned off. */
const headingOf = ({ showTitle, title }: PageForm) =>
  showTitle ? title.trim() || m.website_page_name() : null

function OwnPageEditor() {
  const { recordQuery } = Route.useRouteContext()
  const { data: page } = useSuspenseQuery({
    ...recordQuery,
    refetchInterval: ({ state }) => untilTurn(state.data?.schedule),
  })
  const { data: live } = useSuspenseQuery(liveLookQuery)
  const { id, address, visible, webUrl } = page
  const api = useMemo(() => pageApi(id), [id])
  const lookOf = useMemo(() => {
    const look = toPreviewLook(live)
    return () => look
  }, [live])
  const { scheduled = false } = Route.useSearch()
  const navigate = useNavigate()
  const canEdit = useCan('settings.edit')
  const [asking, setAsking] = useState<'hide' | 'delete' | null>(null)
  const close = () => setAsking(null)
  const state = pageStateOf(page)
  return (
    <>
      <PageOrScheduled
        // Another page has steps of its own to undo.
        key={id}
        scheduled={scheduled}
        onScheduled={(next, ignoreBlocker) => {
          const search = { scheduled: next || undefined }
          void navigate({ from: Route.fullPath, to: '.', search, ignoreBlocker })
        }}
        record={page}
        api={api}
        titleOf={({ title }) => title || m.website_page_name()}
        pageId={id}
        url={visible && webUrl ? new URL(pagePath(address), webUrl).href : undefined}
        hidden={
          visible
            ? undefined
            : {
                short: pageStateLabels[state],
                long:
                  state === 'new' ? m.website_page_new_status() : m.website_page_hidden_status(),
              }
        }
        seen={state !== 'new'}
        check={checkPage}
        blanksOf={blanksOf}
        detailsLabel={m.website_page_details()}
        detailsHint={m.website_page_top()}
        details={(props) => <PageDetailsSettings {...props} record={page} />}
        wrongDetails={m.website_page_incomplete()}
        lookOf={lookOf}
        headingOf={headingOf}
        menu={
          canEdit && (
            <>
              <MenuSeparator />
              {visible && (
                <MenuItem onSelect={() => setAsking('hide')}>{m.website_hide_page()}</MenuItem>
              )}
              <MenuItem onSelect={() => setAsking('delete')} className="text-danger">
                {m.website_delete_page()}
              </MenuItem>
            </>
          )
        }
      />
      {asking === 'hide' && <HidePageDialog page={page} onClose={close} />}
      {asking === 'delete' && (
        <DeletePageDialog
          page={page}
          onClose={close}
          onDone={() => void navigate({ to: '/website/pages', ignoreBlocker: true })}
        />
      )}
    </>
  )
}
