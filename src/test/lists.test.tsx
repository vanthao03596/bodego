import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OrderRow } from '../features/orders/model'
import type { SavedView } from '../lib/list-settings'
import { fakeApi, openApp, staff } from './app'

const order: OrderRow = {
  id: 1,
  number: '#1001',
  createdAt: '2026-01-02T03:04:05Z',
  customer: 'Mai',
  phone: null,
  financialStatus: 'paid',
  fulfillmentStatus: 'fulfilled',
  returnStatus: 'no_return',
  deliveryStatus: null,
  cancelledAt: null,
  closedAt: null,
  channel: 'Facebook',
  city: 'Hà Nội',
  note: 'Gọi trước',
  itemCount: 2,
  total: 330_000,
  balance: 0,
}
const paid: SavedView = {
  id: 5,
  list: 'orders',
  name: 'Đã trả tiền',
  search: { sort: 'createdAt', dir: 'desc', needs: 'shipping', financial: 'paid' },
}

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  // Viewers set up their own lists too.
  api.signedIn = staff(7, 'Grace', 'viewer')
  api.on['GET /v1/orders'] = () => ({
    items: [order],
    total: 1,
    page: 1,
    pageSize: 25,
    pageCount: 1,
  })
})
const button = (name: string) => screen.findByRole('button', { name })
const tab = (name: string) => screen.findByRole('link', { name })
const sent = (method: string) => api.requests.filter((request) => request.method === method)

describe('saved tabs', () => {
  it('keep the filters that are on, under a name', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/saved-views'] = (body) => ({ id: 6, ...(body as object) })
    const { router } = await openApp('/orders?needs=shipping')
    await screen.findByRole('link', { name: '#1001' })
    // This tab is there already.
    expect(screen.queryByRole('button', { name: 'Lưu thành tab' })).toBeNull()

    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm' }), 'mai')
    await user.click(await button('Lưu thành tab'))
    const dialog = await screen.findByRole('dialog', { name: 'Lưu bộ lọc thành tab' })
    await user.type(within(dialog).getByLabelText('Tên tab'), 'Của Mai')
    await user.click(within(dialog).getByRole('button', { name: 'Lưu' }))

    expect((await tab('Của Mai')).getAttribute('aria-current')).toBe('true')
    expect(sent('POST').map(({ body }) => body)).toEqual([
      {
        list: 'orders',
        name: 'Của Mai',
        search: { q: 'mai', sort: 'createdAt', dir: 'desc', needs: 'shipping' },
      },
    ])
    await waitFor(() => expect(router.state.location.search).toMatchObject({ view: 6 }))
    expect(screen.queryByRole('button', { name: /^Lưu/ })).toBeNull()
  })

  it('open with their filters, which all show, and take changes', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/list-settings'] = () => ({ views: [paid], columns: [] })
    api.on['PATCH /v1/saved-views/5'] = (body) => ({ ...paid, ...(body as object) })
    const { router } = await openApp('/orders?state=open')
    await user.click(await tab('Đã trả tiền'))
    await tab('Bỏ lọc Việc cần làm: Chờ giao')
    expect(router.state.location.search).toMatchObject({ financial: 'paid', view: 5 })
    expect(router.state.location.search).not.toHaveProperty('state')

    await user.click(await tab('Bỏ lọc Thanh toán: Đã thanh toán'))
    await button('Lưu thành tab mới')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu thay đổi vào tab Đã trả tiền.')
    expect(sent('PATCH').map(({ body }) => body)).toEqual([
      { search: { sort: 'createdAt', dir: 'desc', needs: 'shipping' } },
    ])
    expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull()
  })

  it('can be renamed and deleted', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/list-settings'] = () => ({ views: [paid], columns: [] })
    api.on['PATCH /v1/saved-views/5'] = (body) => ({ ...paid, ...(body as object) })
    api.on['DELETE /v1/saved-views/5'] = () => null
    const { router } = await openApp('/orders?view=5&needs=shipping&financial=paid')
    await user.click(await button('Tùy chọn của tab Đã trả tiền'))
    await user.click(await screen.findByRole('menuitem', { name: 'Đổi tên' }))
    const name = await screen.findByLabelText('Tên tab')
    await user.clear(name)
    await user.type(name, 'Đủ tiền{Enter}')

    await user.click(await button('Tùy chọn của tab Đủ tiền'))
    await user.click(await screen.findByRole('menuitem', { name: 'Xóa tab' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Xóa tab Đủ tiền?' })
    await user.click(within(dialog).getByRole('button', { name: 'Xóa tab' }))
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('view'))
    expect(router.state.location.search).not.toHaveProperty('financial')
    expect(screen.queryByRole('link', { name: 'Đủ tiền' })).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('of someone else open as the filters they are', async () => {
    await openApp('/orders?view=99&needs=shipping&financial=paid')
    expect(
      (await screen.findByRole('link', { name: /^Chờ giao/ })).getAttribute('aria-current'),
    ).toBe('true')
    await tab('Bỏ lọc Thanh toán: Đã thanh toán')
    await button('Lưu thành tab')
  })
})

describe('columns', () => {
  const headers = () => screen.getAllByRole('columnheader').map(({ textContent }) => textContent)

  it('can be shown, hidden and put back', async () => {
    const user = userEvent.setup()
    api.on['PUT /v1/list-columns/orders'] = (body) => ({ list: 'orders', ...(body as object) })
    api.on['DELETE /v1/list-columns/orders'] = () => null
    await openApp('/orders')
    await user.click(await button('Cột'))
    const usual = headers()
    expect(usual).toHaveLength(6)

    const picker = await screen.findByRole('dialog', { name: 'Cột' })
    await user.click(within(picker).getByRole('checkbox', { name: 'Tỉnh thành' }))
    await user.click(within(picker).getByRole('checkbox', { name: 'Ngày' }))
    await screen.findByText('Hà Nội')
    expect(headers()).toEqual([
      'Đơn hàng',
      'Khách hàng',
      'Trạng thái',
      'Số lượng',
      'Tổng cộng',
      'Tỉnh thành',
    ])
    await waitFor(() => expect(sent('PUT')).toHaveLength(2))
    expect(sent('PUT').at(-1)?.body).toEqual({
      ordered: ['createdAt', 'customer', 'status', 'items', 'total', 'channel', 'city', 'note'],
      hidden: ['channel', 'note', 'createdAt'],
    })

    await user.click(within(picker).getByRole('button', { name: 'Về mặc định' }))
    expect(headers()).toEqual(usual)
    await waitFor(() => expect(sent('DELETE')).toHaveLength(1))
  })

  it('follow the saved choice', async () => {
    api.on['GET /v1/list-settings'] = () => ({
      views: [],
      columns: [{ list: 'orders', ordered: ['total', 'customer'], hidden: ['status'] }],
    })
    await openApp('/orders')
    await screen.findByRole('link', { name: '#1001' })
    expect(headers().slice(0, 4)).toEqual(['Đơn hàng', 'Ngày', 'Tổng cộng', 'Khách hàng'])
  })

  it('go back when saving fails', async () => {
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await button('Cột'))
    const picker = await screen.findByRole('dialog', { name: 'Cột' })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await user.click(within(picker).getByRole('checkbox', { name: 'Ngày' }))
    await screen.findByText(/no handler for PUT/)
    await waitFor(() => expect(headers()).toContain('Ngày'))
  })
})
