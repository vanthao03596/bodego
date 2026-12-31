import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/lora/500.css'
import '@fontsource/nunito/700.css'
import '@fontsource/playfair-display/500.css'
import '@fontsource/wix-madefor-display/500.css'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'

import { pageTitle } from '../../config/app'
import {
  loadScheduled,
  scheduledSearch,
  websiteApi,
  websiteSettingsQuery,
} from '../../features/website/api'
import { checkWebsite, toPreviewLook, untilTurn } from '../../features/website/model'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'
import { PageOrScheduled } from './-components/website-editor'
import { WebsiteError, WebsiteSkeleton } from './-components/website-skeleton'
import { LookSettings } from './-components/website-look'

export const Route = createFileRoute('/_app/website')({
  staticData: { wholeScreen: true },
  validateSearch: scheduledSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps: { scheduled = false } }) => {
    const settings = await loadQuery(queryClient, websiteSettingsQuery)
    if (scheduled !== (await loadScheduled(queryClient, websiteApi, settings, scheduled))) {
      throw redirect({ to: '/website', replace: true })
    }
  },
  head: () => ({ meta: [{ title: pageTitle(m.website()) }] }),
  pendingComponent: () => <WebsiteSkeleton title={m.website_home()} />,
  errorComponent: WebsiteError,
  component: WebsitePage,
})

/** The home page, together with the look of the whole website. */
function WebsitePage() {
  const { data: settings } = useSuspenseQuery({
    ...websiteSettingsQuery,
    refetchInterval: ({ state }) => untilTurn(state.data?.schedule),
  })
  const { scheduled = false } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <PageOrScheduled
      scheduled={scheduled}
      onScheduled={(next, ignoreBlocker) =>
        void navigate({ search: { scheduled: next || undefined }, ignoreBlocker })
      }
      record={settings}
      api={websiteApi}
      titleOf={() => m.website_home()}
      url={settings.webUrl}
      check={checkWebsite}
      detailsLabel={m.website_look()}
      detailsHint={m.website_header()}
      details={(props) => <LookSettings {...props} />}
      wrongDetails={m.website_look_unreadable()}
      lookOf={toPreviewLook}
    />
  )
}
