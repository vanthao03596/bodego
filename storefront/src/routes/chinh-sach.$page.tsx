import { createFileRoute, notFound } from '@tanstack/react-router'

import { formatMinutes, howLong } from '../lib/format'
import { pageHead } from '../lib/head'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../messages'

const findPolicy = (page: string) => Object.entries(m.policies).find(([one]) => one === page)?.[1]

export const Route = createFileRoute('/chinh-sach/$page')({
  loader: ({ params }) => {
    if (!findPolicy(params.page)) throw notFound()
  },
  head: ({ matches, params }) =>
    pageHead(matches, {
      title: findPolicy(params.page)?.title,
      path: `/chinh-sach/${params.page}`,
    }),
  component: PolicyPage,
})

function PolicyPage() {
  const policy = findPolicy(Route.useParams().page)
  const about = { ...useShop(), ...useMoney(), howLong, formatMinutes }
  return (
    <main className="shell flex max-w-3xl flex-col gap-5 pt-7 pb-14 md:pt-12">
      <h1 className="text-3xl font-extrabold">{policy?.title}</h1>
      <div className="prose">{policy?.body(about)}</div>
    </main>
  )
}
