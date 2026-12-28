import { screen, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

import type { Channel } from '../features/channels/api'
import type { Product } from '../features/products/model'
import { fakeApi, staff } from './app'

export const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

export const website: Channel = { id: 1, name: 'Website', productCount: 0 }
export const variant = {
  id: 5,
  title: 'Default Title',
  imageId: null,
  optionValues: [],
  price: 100_000,
  compareAtPrice: null,
  sku: 'BAG',
  unitCost: null,
  weightG: 0,
  tracked: false,
  requiresShipping: true,
  taxable: true,
  oversell: false,
  inventoryItemId: 9,
  available: 0,
}
export const bag: Product = {
  id: 1,
  title: 'Bag',
  handle: 'bag',
  status: 'active',
  description: '<p>Made of <strong>canvas</strong>.</p>',
  images: [
    { id: 'aaa', alt: 'Front' },
    { id: 'bbb', alt: '' },
  ],
  specs: [],
  attributes: {},
  options: [],
  variants: [variant],
  categoryId: null,
  channels: [],
}

export const button = (name: string | RegExp) => screen.findByRole('button', { name })

/** Chooses from the menu of an image. */
export const act = async (user: UserEvent, image: string, action: string) => {
  await user.click(await button(`Thao tác với ${image}`))
  await user.click(await screen.findByRole('menuitem', { name: action }))
}

/** Clicks the cell and types, as in a spreadsheet. */
export const fill = async (user: UserEvent, sheet: HTMLElement, cell: number, text: string) => {
  await user.click(within(sheet).getAllByRole('gridcell')[cell])
  await user.keyboard(`${text}{Enter}`)
}

/** An API with one sales channel, category and customer group, for someone who may edit products. */
export function catalogApi() {
  const api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/channels'] = () => page([website])
  api.on['GET /v1/categories'] = () => page([{ id: 6, name: 'Bags', groups: [], productCount: 1 }])
  api.on['GET /v1/customer-groups'] = () =>
    page([{ id: 3, name: 'Wholesale', minOrders: null, memberCount: 0 }])
  return api
}
