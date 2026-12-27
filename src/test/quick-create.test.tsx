import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { createAgent } from '@ui-sdk/react/agent'
import { beforeEach, expect, it } from 'vitest'

import type { Category } from '../features/categories/api'
import { guessCustomer } from '../features/customers/customer-dialog'
import type { CustomerGroup } from '../features/customers/model'
import { fakeApi, openApp, staff } from './app'

/* A picker offers to make what it didn't find, and chooses it once it's saved. */

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

let api: ReturnType<typeof fakeApi>
let categories: Array<Category>
let groups: Array<CustomerGroup>
const sent = (path: string) =>
  api.requests.filter((request) => request.method === 'POST' && request.path === path)

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  categories = [{ id: 6, name: 'Áo', groups: [], productCount: 1 }]
  groups = [{ id: 3, name: 'VIP', minOrders: null, memberCount: 0 }]
  api.on['GET /v1/channels'] = () => page([])
  api.on['GET /v1/locations'] = () => page([])
  api.on['GET /v1/categories'] = () => page(categories)
  api.on['GET /v1/customer-groups'] = () => page(groups)
  api.on['POST /v1/categories'] = (body) => {
    const added = { id: 8, groups: [], productCount: 0, ...(body as { name: string }) }
    categories = [...categories, added]
    return added
  }
  api.on['POST /v1/customer-groups'] = (body) => {
    const added = { id: 9, memberCount: 0, ...(body as { name: string; minOrders: null }) }
    groups = [...groups, added]
    return added
  }
})

it('makes a category from the product form, with only the keyboard', async () => {
  const user = userEvent.setup()
  await openApp('/products/new')
  const picker = await screen.findByRole('combobox', { name: 'Danh mục' })
  await user.click(picker)
  // It ignores accents, and doesn't offer to make what's there.
  await user.keyboard('áo')
  await screen.findByRole('option', { name: 'Áo' })
  expect(screen.queryByRole('option', { name: /^Tạo/ })).toBeNull()

  await user.clear(picker)
  await user.keyboard('Túi')
  await screen.findByRole('option', { name: 'Tạo danh mục “Túi”' })
  await user.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog', { name: 'Thêm danh mục' })
  expect(within(dialog).getByLabelText('Tên')).toHaveProperty('value', 'Túi')
  await user.click(within(dialog).getByLabelText('Tên'))
  await user.keyboard(' xách{Enter}')
  await waitFor(() => expect(picker).toHaveProperty('value', 'Túi xách'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(picker)
  expect(sent('/v1/categories').map(({ body }) => body)).toEqual([{ name: 'Túi xách' }])
  expect(sent('/v1/products')).toEqual([])

  await user.click(screen.getByRole('button', { name: 'Bỏ chọn' }))
  expect(picker).toHaveProperty('value', '')
})

it('makes a collection for a discount', async () => {
  const user = userEvent.setup()
  const sale = { type: 'collection', id: 1, label: 'Sale' }
  api.on['GET /v1/discount-targets'] = (_body, query) =>
    'sale'.includes(query.get('q')!.toLowerCase())
      ? [sale]
      : // A product with the same name is no reason not to make the collection.
        [{ type: 'product', id: 2, label: query.get('q') }]
  api.on['GET /v1/products'] = () => page([])
  api.on['POST /v1/collections'] = (body) => ({
    ...(body as object),
    id: 5,
    rebuiltAt: null,
    included: [],
    excluded: [],
    products: [],
    total: 0,
  })
  await openApp('/discounts/new')
  await user.click(await screen.findByLabelText('Loại'))
  await user.click(await screen.findByRole('option', { name: 'Giảm giá sản phẩm' }))
  const all = screen.queryByRole('checkbox', { name: 'Mọi sản phẩm', checked: true })
  if (all) await user.click(all)
  const picker = screen.getByRole('combobox', { name: 'Sản phẩm và bộ sưu tập' })

  await user.type(picker, 'sale')
  await user.click(await screen.findByRole('option', { name: /^Sale/ }))
  await user.type(picker, 'sale')
  await screen.findByText('Không tìm thấy')
  expect(screen.queryByRole('option')).toBeNull()

  await user.clear(picker)
  await user.type(picker, 'Tết')
  await user.click(await screen.findByRole('option', { name: 'Tạo bộ sưu tập “Tết”' }))
  let dialog = await screen.findByRole('dialog', { name: 'Thêm bộ sưu tập' })
  await user.click(within(dialog).getByRole('button', { name: 'Hủy' }))
  await waitFor(() => expect(document.activeElement).toBe(picker))
  // Getting the focus back doesn't open the list again.
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(sent('/v1/collections')).toEqual([])

  await user.type(picker, 'Tết')
  await user.click(await screen.findByRole('option', { name: 'Tạo bộ sưu tập “Tết”' }))
  dialog = await screen.findByRole('dialog', { name: 'Thêm bộ sưu tập' })
  await user.click(within(dialog).getByRole('button', { name: 'Tạo và chọn' }))
  await screen.findByRole('button', { name: 'Bỏ Tết' })
  expect(screen.getByRole('button', { name: 'Bỏ Sale' })).toBeTruthy()
  expect(sent('/v1/collections')[0].body).toMatchObject({ title: 'Tết', handle: 'tet' })
})

it('makes a customer for an order, and keeps the address typed before', async () => {
  const user = userEvent.setup()
  api.on['GET /v1/customers'] = () => page([])
  const saved = {
    id: 4,
    firstName: 'An',
    lastName: 'Nguyễn Văn',
    email: null,
    phone: '+84900000000',
    state: 'guest',
    acceptsMarketing: false,
    createdAt: '2026-01-01T00:00:00Z',
    orderCount: 0,
    spent: 0,
    groupIds: [],
    addresses: [],
  }
  api.on['POST /v1/customers'] = () => saved
  api.on['GET /v1/customers/4'] = () => saved
  await openApp('/orders/new')
  await user.type(await screen.findByLabelText('Địa chỉ'), '1 Lê Lợi')
  await user.type(screen.getByRole('combobox', { name: /^Khách hàng/ }), 'Nguyễn Văn An')
  await user.click(await screen.findByRole('option', { name: 'Tạo khách hàng “Nguyễn Văn An”' }))
  const dialog = await screen.findByRole('dialog', { name: 'Thêm khách hàng' })
  await user.type(within(dialog).getByLabelText('Số điện thoại'), '0900000000')
  await user.click(within(dialog).getByRole('button', { name: 'Tạo và chọn' }))
  await screen.findByRole('button', { name: 'Bỏ Nguyễn Văn An' })
  expect(sent('/v1/customers')[0].body).toMatchObject({
    firstName: 'An',
    lastName: 'Nguyễn Văn',
    phone: '0900000000',
  })
  expect(screen.getByLabelText('Số điện thoại')).toHaveProperty('value', '+84900000000')
  expect(screen.getByLabelText('Địa chỉ')).toHaveProperty('value', '1 Lê Lợi')
  expect(screen.getByLabelText('Tên')).toHaveProperty('value', 'An')
})

it('makes a customer group and ticks it', async () => {
  const user = userEvent.setup()
  await openApp('/customers/new')
  await user.click(await screen.findByRole('button', { name: 'Tạo nhóm' }))
  const dialog = await screen.findByRole('dialog', { name: 'Thêm nhóm' })
  await user.type(within(dialog).getByLabelText('Tên'), 'Đại lý')
  await user.click(within(dialog).getByRole('button', { name: 'Lưu' }))
  expect(await screen.findByRole('checkbox', { name: 'Đại lý', checked: true })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'VIP', checked: false })).toBeTruthy()
})

it("doesn't offer to make a group to someone who may not", async () => {
  api.signedIn = staff(8, 'Kim', ['customers.view', 'customers.edit', 'contacts.view'])
  await openApp('/customers/new')
  await screen.findByRole('checkbox', { name: 'VIP' })
  expect(screen.queryByRole('button', { name: 'Tạo nhóm' })).toBeNull()
})

it('puts what was searched for in the right field of a customer', () => {
  expect(guessCustomer('0901 234 567')).toMatchObject({ phone: '0901 234 567', firstName: '' })
  expect(guessCustomer('an@example.com')).toMatchObject({ email: 'an@example.com', firstName: '' })
  expect(guessCustomer('An')).toMatchObject({ firstName: 'An', lastName: '' })
})

it('an agent can choose a category by its name', async () => {
  await openApp('/products/new')
  const picker = await screen.findByRole('combobox', { name: 'Danh mục' })
  const agent = createAgent({ allow: () => true })
  const chosen = await agent.act({
    steps: [{ ref: 'Danh mục', action: 'setValue', args: ['Áo'] }],
  })
  expect(chosen).toMatchObject({ ok: true })
  await waitFor(() => expect(picker).toHaveProperty('value', 'Áo'))
})
