import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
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
    const save = await button('Lưu thay đổi')
    expect(screen.getByRole('textbox', { name: 'Mô tả' }).textContent).toBe('Made of canvas.')
    expect(save).toHaveProperty('disabled', true)

    await user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, [
      new File(['1'], 'side.png', { type: 'image/png' }),
      new File(['2'], 'back.png', { type: 'image/png' }),
    ])
    await user.type(await screen.findByLabelText('Mô tả ảnh 4'), 'Back')
    await user.click(await button('Đưa Back lên trước'))
    await user.click(await button('Bỏ Front'))
    await waitFor(() => expect(save).toHaveProperty('disabled', false))
    await user.click(save)
    await screen.findByText('Đã lưu Bag.')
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
    await user.click(await button('Bỏ Front'))
    await user.click(await button('Bỏ ảnh 1'))
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toEqual({ images: [] })
  })

  it("lets viewers look but doesn't give them an editor", async () => {
    api.signedIn = staff(8, 'Vic', 'viewer')
    await openApp('/products/1')
    const text = await screen.findByRole('textbox', { name: 'Mô tả' })
    expect(text.getAttribute('contenteditable')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Đậm' })).toBeNull()
    expect(await button('Thêm ảnh')).toHaveProperty('disabled', true)
  })
})

describe('a new product', () => {
  it('has a category, a date per channel and its first stock', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/products'] = () => bag
    api.on['GET /v1/products/1'] = () => bag
    await openApp('/products/new')
    await user.type(await screen.findByLabelText('Tên'), 'Bag')
    await choose(user, screen.getByLabelText('Danh mục'), 'Bags')
    await user.click(screen.getByRole('checkbox', { name: 'Website' }))
    expect(screen.queryByLabelText('Bán trên Website từ')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Hẹn ngày bán trên Website' }))
    fireEvent.change(screen.getByLabelText('Bán trên Website từ'), {
      target: { value: '2030-01-01T09:00' },
    })
    await user.type(screen.getByLabelText(/^Giá(,|$)/), '100000')
    await user.type(screen.getByLabelText(/^Tồn kho/), '12')
    await user.click(await button('Tạo sản phẩm'))
    await screen.findByText('Đã tạo Bag.')
    expect(sent('POST', '/v1/products')[0].body).toMatchObject({
      categoryId: 6,
      channels: [{ channelId: 1, publishAt: new Date('2030-01-01T09:00').toISOString() }],
      variants: [{ price: 100_000, initialStock: 12 }],
    })
  })
})

/** Clicks the cell and types, as in a spreadsheet. */
const fill = async (user: UserEvent, sheet: HTMLElement, cell: number, text: string) => {
  await user.click(within(sheet).getAllByRole('gridcell')[cell])
  await user.keyboard(`${text}{Enter}`)
}

describe('several variants', () => {
  it('get the same price at once, and keep what was left empty', async () => {
    const user = userEvent.setup()
    const [first] = bag.variants
    const variants = ['S', 'M', 'L'].map((size, index) => ({
      ...first,
      id: index + 1,
      sku: size,
      optionValues: [size],
      weightG: 100 + index,
    }))
    const sized = { ...bag, options: [{ name: 'Size', values: ['S', 'M', 'L'] }], variants }
    api.on['GET /v1/products/1'] = () => sized
    api.on['PATCH /v1/products/1'] = () => sized
    await openApp('/products/1')
    await user.click(await button('Sửa nhiều biến thể'))
    const dialog = await screen.findByRole('dialog', { name: 'Sửa nhiều biến thể' })
    await user.type(within(dialog).getByLabelText('Giá'), 'x')
    expect(within(dialog).getByRole('button', { name: 'Áp dụng cho 3 biến thể' })).toHaveProperty(
      'disabled',
      true,
    )
    await user.clear(within(dialog).getByLabelText('Giá'))
    await user.type(within(dialog).getByLabelText('Giá'), '250.000')
    await choose(user, within(dialog).getByLabelText('Áp dụng cho'), 'Size: M')
    await user.click(within(dialog).getByRole('button', { name: 'Áp dụng cho 1 biến thể' }))
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({
      variants: [
        { price: first.price, weightG: 100 },
        { price: 250_000, weightG: 101 },
        { price: first.price, weightG: 102 },
      ],
    })
  })
})

describe('the sheet of a form', () => {
  it('fills in the variants of a product', async () => {
    const user = userEvent.setup()
    const [first] = bag.variants
    const variants = ['S', 'M'].map((size, index) => ({
      ...first,
      id: index + 1,
      sku: size,
      optionValues: [size],
    }))
    const sized = { ...bag, options: [{ name: 'Size', values: ['S', 'M'] }], variants }
    api.on['GET /v1/products/1'] = () => sized
    api.on['PATCH /v1/products/1'] = () => sized
    await openApp('/products/1')
    await user.click(await button('Nhập nhanh'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhập nhanh biến thể' })
    await fill(user, dialog, 7, 'x')
    const apply = within(dialog).getByRole('button', { name: 'Áp dụng' })
    expect(apply).toHaveProperty('disabled', true)
    // Escape would lose what was filled in.
    await user.keyboard('{Escape}')
    await fill(user, dialog, 7, '250000.00')
    await user.click(apply)
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({
      variants: [{ price: first.price }, { price: 250_000 }],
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
    await user.click(await button('Đặt làm mặc định'))
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText(/^Đã lưu/)
    await user.click(await button('Bỏ địa chỉ 2'))
    await waitFor(async () =>
      expect(await button('Lưu thay đổi')).toHaveProperty('disabled', false),
    )
    await user.click(await button('Lưu thay đổi'))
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
    await user.type(await screen.findByLabelText('Tên'), 'Wholesale prices')
    const percent = screen.getByLabelText('Thay đổi mọi giá (%)')
    await user.clear(percent)
    await user.type(percent, '-12.5')
    await user.click(await button('Thêm đối tượng'))
    await choose(user, screen.getByLabelText('Khách hàng'), 'Wholesale')
    for (const price of ['80.000', '70.000']) {
      await user.click(screen.getByRole('combobox', { name: 'Thêm sản phẩm' }))
      await user.click(await screen.findByRole('option', { name: /Bag/ }))
      await user.type(screen.getAllByLabelText('Giá, Bag').at(-1)!, price)
    }
    // The second price for the same variant needs its own quantity.
    const quantity = screen.getAllByLabelText('Từ số lượng, Bag')[1]
    await user.type(quantity, '1')
    await user.click(await button('Tạo bảng giá'))
    await screen.findByText('Số lượng này đã có giá.')
    await user.click(await button('Nhập nhanh'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhập nhanh giá riêng' })
    await fill(user, dialog, 6, '10')
    await user.click(within(dialog).getByRole('button', { name: 'Áp dụng' }))
    await waitFor(() => expect(screen.queryByText('Số lượng này đã có giá.')).toBeNull())
    await user.click(await button('Tạo bảng giá'))
    await screen.findByText('Đã tạo Wholesale prices.')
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
    await user.click(await button('Thêm kênh'))
    const dialog = await screen.findByRole('dialog', { name: 'Thêm kênh' })
    await user.type(within(dialog).getByLabelText('Tên'), 'Market')
    await user.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    await user.click(await button('Thêm mọi sản phẩm đang bán vào Market'))
    await screen.findByText('13 sản phẩm đang bán trên Market.')
    expect(await screen.findByRole('link', { name: '13 sản phẩm trên Market' })).toBeTruthy()
  })
})
