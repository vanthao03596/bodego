import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Channel } from '../features/channels/api'
import type { Customer } from '../features/customers/model'
import type { PriceList } from '../features/price-lists/model'
import type { Product, VariantRow } from '../features/products/model'
import { choose, fakeApi, openApp, staff } from './app'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({ resizeImage: async (file: Blob) => file }))

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

const website: Channel = { id: 1, name: 'Website', productCount: 0 }
const variant = {
  id: 5,
  title: 'Default Title',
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
const bag: Product = {
  id: 1,
  title: 'Bag',
  handle: 'bag',
  status: 'active',
  description: '<p>Made of <strong>canvas</strong>.</p>',
  images: [
    { id: 'aaa', alt: 'Front' },
    { id: 'bbb', alt: '' },
  ],
  attributes: {},
  options: [],
  variants: [variant],
  categoryId: null,
  channels: [],
}

const button = (name: string | RegExp) => screen.findByRole('button', { name })

let api: ReturnType<typeof fakeApi>
const sent = (method: string, path: string) =>
  api.requests.filter((request) => request.method === method && request.path === path)

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/channels'] = () => page([website])
  api.on['GET /v1/categories'] = () => page([{ id: 6, name: 'Bags', productCount: 1 }])
  api.on['GET /v1/customer-groups'] = () =>
    page([{ id: 3, name: 'Wholesale', minOrders: null, memberCount: 0 }])
})

describe('product images and description', () => {
  beforeEach(() => {
    let saved = bag
    api.on['GET /v1/products/1'] = () => saved
    api.on['PATCH /v1/products/1'] = (body) => (saved = { ...saved, ...(body as Partial<Product>) })
    let uploads = 0
    api.on['POST /v1/images'] = () => ({ id: `new-${++uploads}` })
  })

  it('uploads, orders and removes images, and saves only them', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    await openApp('/products/1')
    const save = await button('Save changes')
    expect(screen.getByRole('textbox', { name: 'Description' }).textContent).toBe('Made of canvas.')
    expect(save).toHaveProperty('disabled', true)

    await user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, [
      new File(['1'], 'side.png', { type: 'image/png' }),
      new File(['2'], 'back.png', { type: 'image/png' }),
    ])
    await user.type(await screen.findByLabelText('Description of image 4'), 'Back')
    await user.click(await button('Move Back earlier'))
    await user.click(await button('Remove Front'))
    await waitFor(() => expect(save).toHaveProperty('disabled', false))
    await user.click(save)
    await screen.findByText('Saved Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toEqual({
      images: [
        { id: 'bbb', alt: '' },
        { id: 'new-2', alt: 'Back' },
        { id: 'new-1', alt: '' },
      ],
    })
  })

  it('can remove the last image', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.click(await button('Remove Front'))
    await user.click(await button('Remove image 1'))
    await user.click(await button('Save changes'))
    await screen.findByText('Saved Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toEqual({ images: [] })
  })

  it("lets viewers look but doesn't give them an editor", async () => {
    api.signedIn = staff(8, 'Vic', 'viewer')
    await openApp('/products/1')
    const text = await screen.findByRole('textbox', { name: 'Description' })
    expect(text.getAttribute('contenteditable')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull()
    expect(await button('Add images')).toHaveProperty('disabled', true)
  })
})

describe('a new product', () => {
  it('has a category, a date per channel and its first stock', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/products'] = () => bag
    api.on['GET /v1/products/1'] = () => bag
    await openApp('/products/new')
    await user.type(await screen.findByLabelText('Title'), 'Bag')
    await choose(user, screen.getByLabelText('Category'), 'Bags')
    await user.click(screen.getByRole('checkbox', { name: 'Website' }))
    fireEvent.change(screen.getByLabelText('On Website from'), {
      target: { value: '2030-01-01T09:00' },
    })
    await user.type(screen.getByLabelText(/^Price/), '100000')
    await user.type(screen.getByLabelText(/^In stock/), '12')
    await user.click(await button('Create product'))
    await screen.findByText('Created Bag.')
    expect(sent('POST', '/v1/products')[0].body).toMatchObject({
      categoryId: 6,
      channels: [{ channelId: 1, publishAt: new Date('2030-01-01T09:00').toISOString() }],
      variants: [{ price: 100_000, initialStock: 12 }],
    })
  })
})

describe('customer addresses', () => {
  it('can change the default and remove one', async () => {
    const user = userEvent.setup()
    const address = (address1: string) => ({
      first_name: '',
      last_name: '',
      phone: '',
      address1,
      ward: '',
      city: 'Huế',
      country: 'VN',
    })
    let customer: Customer = {
      id: 1,
      firstName: 'Mai',
      lastName: null,
      email: null,
      phone: '+84900000000',
      state: 'guest',
      acceptsMarketing: false,
      createdAt: '2026-01-01T00:00:00Z',
      orderCount: 0,
      spent: 0,
      groupIds: [],
      addresses: [address('1 Lê Lợi'), address('2 Lê Lợi')],
    }
    api.on['GET /v1/customers/1'] = () => customer
    api.on['GET /v1/orders'] = () => page([])
    api.on['PATCH /v1/customers/1'] = (body) =>
      (customer = { ...customer, ...(body as Partial<Customer>) })
    await openApp('/customers/1')
    await user.click(await button('Make default'))
    await user.click(await button('Save changes'))
    await screen.findByText(/^Saved/)
    await user.click(await button('Remove address 2'))
    await waitFor(async () =>
      expect(await button('Save changes')).toHaveProperty('disabled', false),
    )
    await user.click(await button('Save changes'))
    await waitFor(() => expect(sent('PATCH', '/v1/customers/1')).toHaveLength(2))
    expect(sent('PATCH', '/v1/customers/1').map(({ body }) => body)).toEqual([
      { addresses: [address('2 Lê Lợi'), address('1 Lê Lợi')] },
      { addresses: [address('2 Lê Lợi')] },
    ])
  })
})

describe('price lists', () => {
  it('creates one for a group, with its own price for a variant', async () => {
    const user = userEvent.setup()
    const found: VariantRow = {
      id: 5,
      productId: 1,
      productTitle: 'Bag',
      title: 'Default Title',
      sku: 'BAG',
      price: 100_000,
      tracked: false,
      available: 0,
    }
    api.on['GET /v1/variants'] = () => page([found])
    const saved: PriceList = {
      id: 4,
      name: 'Wholesale prices',
      adjustmentBps: -1250,
      assignments: [],
      prices: [],
    }
    api.on['POST /v1/price-lists'] = () => saved
    api.on['GET /v1/price-lists/4'] = () => saved

    await openApp('/price-lists/new')
    await user.type(await screen.findByLabelText('Name'), 'Wholesale prices')
    const percent = screen.getByLabelText('Change every price by (%)')
    await user.clear(percent)
    await user.type(percent, '-12.5')
    await user.click(await button('Add customers'))
    await choose(user, screen.getByLabelText('Customers'), 'Wholesale')
    for (const price of ['80,000', '70,000']) {
      await user.click(screen.getByRole('combobox', { name: 'Add a product' }))
      await user.click(await screen.findByRole('option', { name: /Bag/ }))
      await user.type(screen.getAllByLabelText('Price, Bag').at(-1)!, price)
    }
    // The second price for the same variant needs its own quantity.
    const quantity = screen.getAllByLabelText('From quantity, Bag')[1]
    await user.type(quantity, '1')
    await user.click(await button('Create price list'))
    await screen.findByText('There is a price for this quantity already.')
    await user.type(quantity, '0')
    await user.click(await button('Create price list'))
    await screen.findByText('Created Wholesale prices.')
    expect(sent('POST', '/v1/price-lists')[0].body).toEqual({
      name: 'Wholesale prices',
      adjustmentBps: -1250,
      assignments: [{ channelId: null, groupId: 3, priority: 100 }],
      prices: [
        { variantId: 5, minQty: 1, price: 80_000 },
        { variantId: 5, minQty: 10, price: 70_000 },
      ],
    })
  })
})

describe('sales channels', () => {
  it('adds one, and puts all products on it', async () => {
    const user = userEvent.setup()
    const channels = [website]
    api.on['GET /v1/channels'] = () => page(channels)
    api.on['POST /v1/channels'] = (body) => {
      channels.push({ id: 2, productCount: 0, ...(body as { name: string }) })
      return channels[1]
    }
    api.on['POST /v1/channels/2/publish-all'] = () =>
      (channels[1] = { ...channels[1], productCount: 13 })
    await openApp('/channels')
    await user.click(await button('New channel'))
    const dialog = await screen.findByRole('dialog', { name: 'New channel' })
    await user.type(within(dialog).getByLabelText('Name'), 'Market')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await user.click(await button('Add all active products to Market'))
    await screen.findByText('13 products are on Market.')
    expect(await screen.findByRole('link', { name: '13 products on Market' })).toBeTruthy()
  })
})
