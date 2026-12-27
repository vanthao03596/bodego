import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
  staff: null,
  city: 'Hà Nội',
  note: 'Gọi trước',
  itemCount: 2,
  total: 330_000,
  balance: 0,
  profit: 120_000,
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
      ordered: [
        'createdAt',
        'customer',
        'status',
        'items',
        'total',
        'channel',
        'staff',
        'city',
        'note',
      ],
      hidden: ['channel', 'staff', 'note', 'createdAt'],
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

describe('selecting', () => {
  const total = 130
  const orders = Array.from({ length: total }, (_, i) => ({
    ...order,
    id: i + 1,
    number: `#${i + 1}`,
  }))
  const box = (name: string) => screen.findByRole('checkbox', { name: `Chọn ${name}` })
  beforeEach(() => {
    api.signedIn = staff(7, 'Grace', 'editor')
    api.on['GET /v1/orders'] = (_body, query) => {
      const page = Number(query.get('page') ?? 1)
      const pageSize = Number(query.get('pageSize') ?? 25)
      const items = orders.slice((page - 1) * pageSize, page * pageSize)
      return { items, total, page, pageSize, pageCount: Math.ceil(total / pageSize) }
    }
    api.on['POST /v1/orders/batch/archive'] = (body) => ({
      results: (body as { orderIds: Array<number> }).orderIds.map((orderId) => ({
        orderId,
        error: null,
      })),
    })
  })

  it('takes everything in between with Shift, both ways', async () => {
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await box('#6'))
    fireEvent.click(await box('#2'), { shiftKey: true })
    await screen.findByText('Đã chọn 5 đơn')
    await user.click(await box('#3'))
    fireEvent.click(await box('#5'), { shiftKey: true })
    expect(await screen.findByText('Đã chọn 2 đơn')).toBeTruthy()
  })

  it('reaches the other pages, and asks before it changes them', async () => {
    const user = userEvent.setup()
    await openApp('/orders?financial=paid')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await screen.findByText('Đã chọn 25 đơn')
    await user.click(await button('Chọn tất cả 130 đơn'))
    await screen.findByText('Đã chọn 130 đơn')
    await user.click(await box('#1'))
    await user.click(await button('Lưu trữ (129)'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Lưu trữ 129 đơn?' })
    expect(sent('POST')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục' }))
    await screen.findByText('Đã lưu trữ 129 đơn.')
    // The API takes 100 at a time.
    const ids = sent('POST').map(({ body }) => (body as { orderIds: Array<number> }).orderIds)
    expect(ids.map(({ length }) => length)).toEqual([100, 29])
    expect(new Set(ids.flat()).size).toBe(129)
    expect(ids.flat()).not.toContain(1)
  })

  it('starts over with other filters', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/orders?financial=paid')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Chọn tất cả 130 đơn'))
    await screen.findByText('Đã chọn 130 đơn')
    await router.navigate({ to: '/orders', search: { financial: 'paid', page: 2 } })
    await box('#26')
    await screen.findByText('Đã chọn 130 đơn')
    await router.navigate({ to: '/orders', search: {} })
    await box('#1')
    await waitFor(() => expect(screen.queryByText(/^Đã chọn/)).toBeNull())
  })
})

describe('a quick look at an order', () => {
  const second = { ...order, id: 2, number: '#1002' }
  beforeEach(() => {
    api.on['GET /v1/orders'] = () => ({
      items: [order, second],
      total: 2,
      page: 1,
      pageSize: 25,
      pageCount: 1,
    })
  })

  it('opens and closes with Space, and goes through the list with the arrows', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    ;(await tab('#1001')).focus()
    await user.keyboard(' ')
    await screen.findByRole('dialog', { name: '#1001' })
    await user.keyboard('{ArrowDown}')
    const panel = await screen.findByRole('dialog', { name: '#1002' })
    expect(within(panel).getByRole('button', { name: 'Đơn dưới' })).toHaveProperty('disabled', true)
    await user.keyboard(' ')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/orders')
  })

  it('leaves Space alone where it does something else', async () => {
    const user = userEvent.setup()
    await openApp('/orders')
    await user.type(await screen.findByRole('searchbox', { name: 'Tìm kiếm' }), 'a b')
    await user.click(await button('Xem nhanh #1002'))
    await screen.findByRole('dialog', { name: '#1002' })
    expect(screen.queryByRole('dialog', { name: '#1001' })).toBeNull()
  })
})

describe('exporting', () => {
  const saved: Array<Blob> = []
  beforeEach(() => {
    saved.length = 0
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    URL.createObjectURL = (file) => {
      saved.push(file as Blob)
      return 'blob:file'
    }
    URL.revokeObjectURL = () => {}
  })
  afterEach(() => vi.restoreAllMocks())

  async function sheetRows() {
    await waitFor(() => expect(saved).toHaveLength(1))
    const files = unzipSync(new Uint8Array(await saved[0].arrayBuffer()))
    const sheet = new DOMParser().parseFromString(
      strFromU8(files['xl/worksheets/sheet1.xml']),
      'text/xml',
    )
    return [...sheet.querySelectorAll('row')].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    )
  }

  it('saves all rows with the filters and columns on screen', async () => {
    api.signedIn = staff(7, 'Grace', ['orders.view', 'export'])
    const asked: Array<URLSearchParams> = []
    api.on['GET /v1/orders/export'] = (_body, query) => {
      asked.push(query)
      const items = Array.from({ length: 130 }, (_, i) => ({
        ...order,
        id: i + 1,
        number: `#${i + 1}`,
        phone: '+84901234567',
      }))
      return { items, total: 130, page: 1, pageSize: 10_000, pageCount: 1 }
    }
    api.on['GET /v1/list-settings'] = () => ({
      views: [],
      columns: [
        {
          list: 'orders',
          ordered: ['number', 'total', 'customer', 'createdAt', 'status', 'items'],
          hidden: ['createdAt', 'status', 'items'],
        },
      ],
    })
    await openApp('/orders?financial=paid&page=2')
    await userEvent.click(await button('Xuất file'))
    const rows = await sheetRows()
    expect(rows).toHaveLength(131)
    expect(rows[0].slice(0, 4)).toEqual(['Đơn hàng', 'Tổng cộng', 'Khách hàng', 'Số điện thoại'])
    expect(rows[130].slice(0, 4)).toEqual(['#130', '330000', 'Mai', '0901234567'])
    expect(rows[0]).not.toContain('Ngày')
    expect(asked.map(String)).toEqual(['financial=paid&sort=createdAt&dir=desc'])
    await screen.findByText('Đã xuất 130 dòng.')
  })

  it('has the profit only for those who may see costs', async () => {
    api.on['GET /v1/orders/export'] = () => ({
      items: [order],
      total: 1,
      page: 1,
      pageSize: 10_000,
      pageCount: 1,
    })
    // Chosen while they still could.
    api.on['GET /v1/list-settings'] = () => ({
      views: [],
      columns: [{ list: 'orders', ordered: ['total', 'profit'], hidden: [] }],
    })
    api.signedIn = staff(7, 'Grace', ['orders.view', 'export'])
    await openApp('/orders')
    await userEvent.click(await button('Xuất file'))
    const [header] = await sheetRows()
    expect(header).not.toContain('Lãi gộp')
    expect(screen.queryByRole('columnheader', { name: 'Lãi gộp' })).toBeNull()

    cleanup()
    saved.length = 0
    api.signedIn = staff(8, 'Kim', ['orders.view', 'products.view', 'costs.view', 'export'])
    await openApp('/orders')
    await screen.findByRole('columnheader', { name: 'Lãi gộp' })
    await userEvent.click(await button('Xuất file'))
    const [titles, row] = await sheetRows()
    expect(row[titles.indexOf('Lãi gộp')]).toBe('120000')
  })

  it('is only for those who may', async () => {
    await openApp('/orders')
    await screen.findByRole('link', { name: '#1001' })
    expect(screen.queryByRole('button', { name: 'Xuất file' })).toBeNull()
  })

  it('says so when it fails', async () => {
    api.signedIn = staff(7, 'Grace')
    await openApp('/orders')
    const save = await button('Xuất file')
    api.on['GET /v1/orders/export'] = () => {
      throw new Error('down')
    }
    await userEvent.click(save)
    await screen.findByRole('alert')
    expect(saved).toHaveLength(0)
  })
})
