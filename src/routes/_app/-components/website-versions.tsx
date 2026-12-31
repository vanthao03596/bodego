import { useQuery } from '@tanstack/react-query'

import { Button } from '../../../components/button'
import { Badge, ListSkeleton } from '../../../components/ui'
import type { websiteApi } from '../../../features/website/api'
import type { WebsiteVersion } from '../../../features/website/model'
import { formatDateTime } from '../../../lib/format'
import { m } from '../../../lib/text'
import { cn, errorMessage } from '../../../lib/utils'

/** When customers started to see it. */
export const versionName = ({ publishedAt }: WebsiteVersion) =>
  publishedAt ? formatDateTime(publishedAt) : m.website_first_version()

/** Everything that customers saw so far, from now to the first page. */
export function VersionList({
  query,
  live,
  chosen,
  onChoose,
}: {
  query: typeof websiteApi.versions
  /** Customers see the newest one, not that it's hidden. */
  live: boolean
  chosen: number
  onChoose: (id: number) => void
}) {
  const { data: versions, error, refetch } = useQuery(query)
  if (!versions) {
    return error ? (
      <div role="alert" className="grid justify-items-start gap-3 p-4 text-sm">
        {errorMessage(error)}
        <Button onClick={() => void refetch()}>{m.try_again()}</Button>
      </div>
    ) : (
      <ListSkeleton rows={4} className="p-4" />
    )
  }
  return (
    <>
      <ol aria-label={m.website_versions()} className="grid gap-1 p-3">
        {versions.map((version) => (
          <li key={version.id}>
            <button
              type="button"
              aria-current={version.id === chosen || undefined}
              onClick={() => onChoose(version.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md border px-3 py-2 text-start',
                version.id === chosen
                  ? 'border-primary bg-primary-subtle'
                  : 'border-transparent hover:bg-muted',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{versionName(version)}</span>
                {version.publishedBy && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {version.publishedBy}
                  </span>
                )}
              </span>
              {version.id === 0 &&
                (live ? (
                  <Badge tone="green">{m.website_live_version()}</Badge>
                ) : (
                  <Badge>{m.website_page_hidden()}</Badge>
                ))}
            </button>
          </li>
        ))}
      </ol>
      <p className="border-t border-border p-4 text-sm text-muted-foreground">
        {versions.length > 1 ? m.website_versions_hint() : m.website_no_versions()}
      </p>
    </>
  )
}
