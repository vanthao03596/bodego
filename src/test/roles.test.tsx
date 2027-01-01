import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { changeSessionInAnotherTab, fakeApi, openApp, page, roles, staff } from './app'

let api: ReturnType<typeof fakeApi>

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
})

const ticked = (box: HTMLElement) => box.getAttribute('aria-checked') === 'true'

const menu = async () => {
  const nav = await screen.findByRole('navigation', { name: 'Chính' })
  return within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent.trim())
}

describe('Roles', () => {
  it('get what a permission needs, and lose what is useless without it', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/roles'] = (body) => ({ ...roles[2], id: 9, ...(body as object) })
    await openApp('/roles/new')

    await user.type(await screen.findByLabelText('Tên'), 'Thu ngân')
    const group = within(screen.getByRole('group', { name: 'Đơn hàng' }))
    const box = (name: RegExp) => group.getByRole('checkbox', { name })
    await user.click(box(/hoàn tiền/i))
    expect(ticked(box(/^xem/i))).toBe(true)
    await user.click(box(/^xem/i))
    expect(ticked(box(/hoàn tiền/i))).toBe(false)
    await user.click(box(/hoàn tiền/i))
    await user.click(screen.getByRole('button', { name: 'Tạo vai trò' }))

    await screen.findByRole('heading', { name: 'Thu ngân', level: 1 })
    expect(api.sent('POST')[0]).toEqual({
      name: 'Thu ngân',
      description: '',
      permissions: ['orders.refund', 'orders.view'],
    })
  })

  it('can be copied', async () => {
    await openApp('/roles/new?from=3')
    const orders = within(await screen.findByRole('group', { name: 'Đơn hàng' }))
    expect(ticked(orders.getByRole('checkbox', { name: /^xem/i }))).toBe(true)
    expect(screen.getByLabelText<HTMLInputElement>('Tên').value).toBe('')
  })

  it("don't let the admin role be changed", async () => {
    api.on['GET /v1/roles/1'] = () => roles[0]
    await openApp('/roles/1')
    await screen.findByText(/Không sửa hay xóa được/)
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})

describe('Someone with few permissions', () => {
  it('starts on the first page they may see, with only those pages in the menu', async () => {
    api.signedIn = staff(8, 'Kim', ['orders.view', 'orders.ship', 'products.view'])
    const { router } = await openApp('/')
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'))
    const pages = await menu()
    expect(pages).toEqual(expect.arrayContaining(['Tổng quan', 'Đơn hàng', 'Sản phẩm']))
    for (const hidden of ['Khách hàng', 'Giảm giá', 'Tồn kho', 'Nhân viên', 'Vai trò'])
      expect(pages).not.toContain(hidden)
    // They ship orders, they don't take them.
    expect(screen.queryByRole('link', { name: 'Tạo đơn hàng' })).toBeNull()
  })

  it('asks for nothing they may not see', async () => {
    api.signedIn = staff(8, 'Kim', [])
    const { router } = await openApp('/')
    await waitFor(() => expect(router.state.location.pathname).toBe('/channels'))
    await menu()
    expect(api.requests.map(({ path }) => path)).not.toContain('/v1/orders/counts')
  })

  it('is told so when they open a page of others', async () => {
    api.signedIn = staff(8, 'Kim', ['orders.view'])
    api.forbidden.add('/v1/customers')
    await openApp('/customers')
    await screen.findByText('Bạn chưa được xem trang này')
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull()
  })

  it('sees a changed role as soon as the API refuses something', async () => {
    api.signedIn = staff(8, 'Kim', ['orders.view', 'customers.view'])
    const { router } = await openApp('/orders')
    expect(await menu()).toContain('Khách hàng')
    api.signedIn = staff(8, 'Kim', ['orders.view'])
    api.forbidden.add('/v1/customers')
    await router.navigate({ to: '/customers' })
    await waitFor(async () => expect(await menu()).not.toContain('Khách hàng'))
  })

  it('gets everything again with a changed role', async () => {
    api.signedIn = staff(8, 'Kim', ['orders.view', 'customers.view'])
    await openApp('/orders')
    await menu()
    const lists = () => api.requests.filter(({ path }) => path === '/v1/orders').length
    await waitFor(() => expect(lists()).toBe(1))
    changeSessionInAnotherTab(
      api,
      staff(8, 'Kim', ['orders.view', 'customers.view', 'contacts.view']),
    )
    await waitFor(() => expect(lists()).toBe(2))
  })
})

describe('The activity log', () => {
  it('says what changed in words', async () => {
    api.on['GET /v1/activity'] = () =>
      page([
        {
          id: 2,
          createdAt: '2026-12-26T03:00:00Z',
          actor: 'Kim',
          action: 'update',
          subject: 'products',
          subjectId: 5,
          title: 'Áo thun',
          currency: 'VND',
          currencyDigits: 0,
          details: {
            changes: [
              { field: 'price', item: 'Đỏ / M', kind: 'changed', from: 100000, to: 120000 },
              { field: 'compareAtPrice', item: 'Default Title', kind: 'changed', from: 9000 },
              { field: 'status', kind: 'changed', from: 'draft', to: 'active' },
              { field: 'description', kind: 'edited' },
            ],
          },
        },
        {
          id: 1,
          createdAt: '2026-12-26T02:00:00Z',
          actor: 'Kim',
          action: 'export',
          subject: 'orders',
          subjectId: null,
          title: '',
          currency: 'VND',
          currencyDigits: 0,
          details: { rows: 1200 },
        },
        {
          id: 3,
          createdAt: '2026-12-26T01:00:00Z',
          actor: 'Kim',
          action: 'update',
          subject: 'suppliers',
          subjectId: 1,
          title: 'Xưởng may',
          currency: 'SGD',
          currencyDigits: 2,
          details: { changes: [{ field: 'unitCost', kind: 'changed', from: 1050, to: 1125 }] },
        },
        {
          id: 4,
          createdAt: '2026-12-26T00:00:00Z',
          actor: 'Kim',
          action: 'create',
          subject: 'carriers',
          subjectId: 1,
          title: 'GHN',
          currency: 'VND',
          currencyDigits: 0,
          details: {},
        },
        {
          id: 5,
          createdAt: '2026-12-25T23:00:00Z',
          actor: 'Kim',
          action: 'create',
          subject: 'bank-connection',
          subjectId: 1,
          title: 'ApiPay',
          currency: 'VND',
          currencyDigits: 0,
          details: {},
        },
      ])
    await openApp('/activity')
    const link = await screen.findByRole('link', { name: 'Áo thun' })
    expect(link.getAttribute('href')).toBe('/products/5')
    const text = screen.getByRole('table').textContent.replaceAll('\u00a0', ' ')
    for (const part of [
      'Sửa sản phẩm Áo thun',
      'Giá (Đỏ / M): 100.000 ₫ → 120.000 ₫',
      'Giá so sánh: 9.000 ₫ → trống',
      'Trạng thái: Bản nháp → Đang bán',
      'Mô tả: đã sửa',
      'Xuất file đơn hàng',
      '1.200 dòng',
      // From before the shop changed its currency.
      'Giá vốn: 10,50 $ → 11,25 $',
      // The shop can have several of these.
      'Thêm kết nối vận chuyển GHN',
      'Thêm kết nối ngân hàng ApiPay',
    ])
      expect(text).toContain(part)
  })
})
