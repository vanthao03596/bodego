import { createServerFn } from '@tanstack/react-start'

import { shopSchema } from '../lib/shop'
import { api } from '../server/api.server'
import { readSite } from '../server/env.server'

/** What every page needs: the shop's details, its menu and what delivery costs. */
export const getShop = createServerFn().handler(async () => ({
  site: readSite(),
  shop: await api('/shop', shopSchema),
}))
