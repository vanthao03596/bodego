import { createFileRoute, notFound } from '@tanstack/react-router'

import { policies } from '../content/policies'
import { pageHead } from '../lib/head'
import { useShop } from '../lib/use-shop'

export const Route = createFileRoute('/chinh-sach/$page')({
  loader: ({ params }) => {
    if (!Object.hasOwn(policies, params.page)) throw notFound()
  },
  head: ({ matches, params }) =>
    pageHead(matches, {
      title: Object.hasOwn(policies, params.page) ? policies[params.page].title : undefined,
      path: `/chinh-sach/${params.page}`,
    }),
  component: PolicyPage,
})

function PolicyPage() {
  const { page } = Route.useParams()
  const about = useShop()
  const { title, body: Body } = policies[page]
  return (
    <main className="shell flex max-w-3xl flex-col gap-5 pt-7 pb-14 md:pt-12">
      <h1 className="text-3xl font-extrabold">{title}</h1>
      <div className="prose">
        <Body {...about} />
      </div>
    </main>
  )
}
