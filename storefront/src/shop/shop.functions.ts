import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { addressFormSchema, homeSchema, pageSchema, panelSchema, shopSchema } from '../lib/shop'
import { orNotFound } from '../server/api.server'
import { readSite } from '../server/env.server'
import { shared } from '../server/shared.server'

/** What every page needs: the shop's details, its menu and what delivery costs. */
export const getShop = createServerFn().handler(async () => {
  return { site: readSite(), shop: await shared('/shop', shopSchema) }
})

export const getHome = createServerFn().handler(() => shared('/home', homeSchema))

/** One of the shop's own. Its handle is another one if it was asked for by an old address. */
export const getPage = createServerFn()
  .validator(z.object({ handle: z.string() }))
  .handler(({ data: { handle } }) => {
    if (!/^[a-z0-9-]{1,100}$/.test(handle)) throw notFound()
    return orNotFound(shared(`/pages/${handle}`, pageSchema))
  })

/** Where staff edit the home page, as an origin: the only page that may show it in a frame. */
export const getPanel = createServerFn().handler(async () => {
  const { url } = await shared('/panel', panelSchema)
  return new URL(url).origin
})

/** What the checkout asks for in the shop's country. */
export const getAddressForm = createServerFn().handler(() =>
  shared('/address-form', addressFormSchema),
)
