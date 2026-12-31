import { createFileRoute, redirect } from '@tanstack/react-router'

import { OwnPage } from '../components/home'
import { pageHead } from '../lib/head'
import { firstPicture } from '../lib/home'
import { getPage } from '../shop/shop.functions'

/** A page that staff put together themselves, such as about us. */
export const Route = createFileRoute('/trang/$handle')({
  loader: async ({ params }) => {
    const page = await getPage({ data: { handle: params.handle } })
    if (page.handle !== params.handle) {
      throw redirect({
        to: '/trang/$handle',
        params: { handle: page.handle },
        search: true,
        statusCode: 301,
        // Browsers would keep it for good, also when the page gets its old address back.
        headers: { 'cache-control': 'no-store' },
      })
    }
    return page
  },
  head: ({ matches, loaderData: page, params }) => {
    const image = page && firstPicture(page.blocks)
    return pageHead(matches, {
      title: page?.title,
      path: `/trang/${params.handle}`,
      description: page?.description,
      image: image && `/images/${image}`,
    })
  },
  component: Page,
})

function Page() {
  return <OwnPage page={Route.useLoaderData()} />
}
