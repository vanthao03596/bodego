import { createFileRoute } from '@tanstack/react-router'

import { Home } from '../components/home'
import { pageHead } from '../lib/head'
import { getHome } from '../shop/shop.functions'

export const Route = createFileRoute('/')({
  loader: () => getHome(),
  head: ({ matches }) => pageHead(matches, { title: undefined, path: '/' }),
  component: HomePage,
})

function HomePage() {
  return <Home blocks={Route.useLoaderData().blocks} />
}
