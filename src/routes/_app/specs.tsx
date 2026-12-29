import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { SimpleList, nameColumn } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allSpecsQuery, specTypeLabels, specsResource } from '../../features/specs/api'
import { SpecDialog } from '../../features/specs/spec-dialog'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/specs')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allSpecsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.specs()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: SpecsPage,
})

function SpecsPage() {
  const { data } = useSuspenseQuery(allSpecsQuery)
  return (
    <SimpleList
      needs={{ edit: 'products.edit', remove: 'products.delete' }}
      title={m.specs()}
      description={m.specs_customers_read_these_to_get()}
      noun={m.noun_spec}
      rows={data.items}
      columns={[
        nameColumn,
        {
          id: 'type',
          header: m.input_type(),
          cell: ({ type, unit, values }) => (
            <>
              <span>{unit ? `${specTypeLabels[type]} (${unit})` : specTypeLabels[type]}</span>
              {values.length > 0 && (
                <span className="line-clamp-2 text-muted-foreground">
                  {values.map(({ name }) => name).join(', ')}
                </span>
              )}
            </>
          ),
        },
        {
          id: 'filter',
          header: m.specs_filter(),
          cell: ({ filter }) => (filter ? m.yes() : m.no()),
        },
        {
          id: 'productCount',
          header: m.products(),
          cell: ({ productCount }) => formatCount(productCount),
        },
      ]}
      remove={specsResource.mutations.remove}
      deleteDescription={m.specs_also_disappears_from_templates()}
      form={(spec, onClose) => <SpecDialog spec={spec} onClose={onClose} />}
    />
  )
}
