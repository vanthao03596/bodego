import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink, FilterChipLink } from '../../../components/links'
import { SearchInput } from '../../../components/search-input'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  projectSortKeys,
  projectStatusLabels,
  projectStatuses,
} from '../../../features/projects/model'
import { createListSearch } from '../../../lib/crud/list-search'

/*
 * Same structure as the users list: this layout owns the search schema and
 * the toolbar, the results are the child index route, and the detail and
 * create pages live in `projects_/`.
 */

const projectsSearch = createListSearch({
  sortKeys: projectSortKeys,
  defaultSort: 'name',
  filters: {
    status: z.array(z.enum(projectStatuses)).default([]).catch([]),
  },
})

export const Route = createFileRoute('/_app/projects')({
  validateSearch: projectsSearch.schema,
  search: { middlewares: [stripSearchParams({ ...projectsSearch.defaults, status: [] })] },
  head: () => ({ meta: [{ title: pageTitle('Projects') }] }),
  component: ProjectsLayout,
})

function ProjectsLayout() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Projects"
        description="Work in progress, and who is responsible for it."
        actions={
          <ButtonLink to="/projects/new" variant="primary">
            <PlusIcon />
            New project
          </ButtonLink>
        }
      />
      <Toolbar />
      <Outlet />
    </div>
  )
}

function Toolbar() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const filtered = search.q !== '' || search.status.length > 0

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <SearchInput
        label="Search"
        placeholder="Project name"
        value={search.q}
        className="w-full sm:w-64"
        // Typing replaces the history entry instead of adding one per keystroke.
        onSearch={(q) =>
          navigate({ search: (prev) => ({ ...prev, q, page: 1 }), replace: true, resetScroll: false })
        }
      />
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-gray-600 dark:text-gray-400">Status</span>
        <div role="group" aria-label="Status" className="flex flex-wrap items-center gap-1.5 py-1">
          {projectStatuses.map((status) => {
            const selected = search.status.includes(status)
            return (
              <FilterChipLink
                key={status}
                from={Route.fullPath}
                search={(prev) => ({
                  ...prev,
                  status: selected
                    ? prev.status.filter((value) => value !== status)
                    : [...prev.status, status],
                  page: 1,
                })}
                selected={selected}
                resetScroll={false}
              >
                {projectStatusLabels[status]}
              </FilterChipLink>
            )
          })}
        </div>
      </div>
      {filtered && (
        <ButtonLink
          from={Route.fullPath}
          // Clears the filters but keeps how the list is sorted and paged.
          search={({ sort, dir, pageSize }) => ({ sort, dir, pageSize })}
          variant="ghost"
          resetScroll={false}
        >
          Clear filters
        </ButtonLink>
      )}
    </div>
  )
}
