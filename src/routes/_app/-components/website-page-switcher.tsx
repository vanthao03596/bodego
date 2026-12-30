import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { CheckIcon, ChevronDownIcon } from '../../../components/icons'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../../components/menu'
import { allPagesQuery } from '../../../features/website/api'
import { pageStateLabels, pageStateOf } from '../../../features/website/model'
import { m } from '../../../lib/text'

/**
 * The name of the page that is open, and the way to the others. They take its place in the history:
 * whoever leaves the editor goes back to where they came from.
 */
export function PageSwitcher({
  title,
  pageId,
}: {
  title: string
  /** None: the home page. */
  pageId: number | undefined
}) {
  const { data } = useQuery(allPagesQuery)
  const navigate = useNavigate()
  return (
    <Menu>
      <MenuTrigger
        variant="ghost"
        size="sm"
        aria-label={m.website_switch_page({ name: title })}
        className="-ml-2 max-w-full justify-start px-2 font-semibold pointer-coarse:-my-2 pointer-coarse:px-2"
      >
        <span className="truncate">{title}</span>
        <ChevronDownIcon className="shrink-0" />
      </MenuTrigger>
      <MenuContent align="start" className="max-h-[70dvh] max-w-80 overflow-y-auto">
        <MenuItem onSelect={() => void navigate({ to: '/website', replace: true })}>
          <Current shown={pageId === undefined} />
          {m.website_home()}
        </MenuItem>
        {data && data.items.length > 0 && <MenuSeparator />}
        {data?.items.map((page) => {
          const state = pageStateOf(page)
          return (
            <MenuItem
              key={page.id}
              onSelect={() =>
                void navigate({
                  to: '/website/pages/$pageId',
                  params: { pageId: page.id },
                  replace: true,
                })
              }
            >
              <Current shown={page.id === pageId} />
              <span className="min-w-0 flex-1 truncate">{page.title}</span>
              {state !== 'visible' && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {pageStateLabels[state]}
                </span>
              )}
            </MenuItem>
          )
        })}
        <MenuSeparator />
        <MenuItem onSelect={() => void navigate({ to: '/website/pages' })}>
          <Current shown={false} />
          {m.website_manage_pages()}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

const Current = ({ shown }: { shown: boolean }) => (
  <CheckIcon className={shown ? 'shrink-0' : 'invisible shrink-0'} />
)
