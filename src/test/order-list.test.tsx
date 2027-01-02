import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Order } from '../features/orders/model'
import { button, choose, gateway, openApp, page, problem } from './app'
import { customer, noCounts, order, orderRow, ordersApi } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

describe('lists', () => {
  it('open an order from anywhere in its row, but not while selecting text', async () => {
    api.on['GET /v1/orders'] = () => page([orderRow(1)])
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    const cell = await screen.findByRole('cell', { name: /^Mai\s*0901234567$/ })

    window.getSelection()?.selectAllChildren(cell)
    fireEvent.click(cell)
    expect(router.state.location.pathname).toBe('/orders')

    window.getSelection()?.removeAllRanges()
    await user.click(cell)
    await screen.findByRole('heading', { name: '#1001' })
  })

  it('go to the next parcel on Enter, which a barcode scanner sends after each number', async () => {
    api.on['GET /v1/orders'] = () =>
      page([1, 2].map((id) => ({ ...orderRow(id), fulfillmentStatus: 'unfulfilled' })))
    api.on['POST /v1/orders/batch/shipments'] = () => ({
      results: [1, 2].map((orderId) => ({ orderId, error: null })),
    })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Giao hàng (2)'))
    const dialog = await screen.findByRole('dialog', { name: 'Giao 2 đơn hàng' })
    await user.click(within(dialog).getByLabelText(/^Mã vận đơn #1001/))
    await user.keyboard('G1{Enter}')
    expect(api.sent('POST')).toEqual([])
    expect(document.activeElement).toBe(within(dialog).getByLabelText(/^Mã vận đơn #1002/))
    await user.keyboard('G2{Enter}')
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: 'Xác nhận đã gửi' }),
    )
    expect(api.sent('POST')).toEqual([])
    await user.keyboard('{Enter}')
    await screen.findByText('Đã gửi 2 đơn.')
    expect(api.sent('POST')[0]).toMatchObject({
      items: [
        { orderId: 1, trackingNumber: 'G1' },
        { orderId: 2, trackingNumber: 'G2' },
      ],
    })
  })

  it('mark the parcels of several orders as delivered', async () => {
    const user = userEvent.setup()
    const orders = [orderRow(1), orderRow(2), orderRow(3)]
    api.on['GET /v1/orders'] = () =>
      page(orders.map((one, i) => ({ ...one, deliveryStatus: i === 0 ? null : 'in_transit' })))
    api.on['POST /v1/orders/batch/deliveries'] = () => ({
      results: [2, 3].map((orderId) => ({ orderId, error: null })),
    })
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Khách đã nhận (2)'))
    await screen.findByText('Khách của 2 đơn đã nhận hàng.')
    expect(api.sent('POST')[0]).toEqual({
      orderIds: [2, 3],
    })
  })

  describe('print the packing slips of the selected orders', () => {
    const ids = Array.from({ length: 130 }, (_, i) => 130 - i)
    const detail = (id: number): Order => ({ ...order, id, number: `#${id}` })
    const printed = vi.fn<() => Array<string | null>>(() =>
      [...document.querySelectorAll('.print-sheet h1 + p')].map(({ textContent }) => textContent),
    )
    const press = async () => {
      api.on['GET /v1/orders'] = () => page(ids.map(orderRow))
      const user = userEvent.setup()
      await openApp('/orders')
      await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
      const print = await button('In phiếu giao hàng')
      await user.click(print)
      return print
    }
    beforeEach(() => {
      printed.mockClear()
      vi.stubGlobal('print', printed)
    })

    it('in the order of the list, with few requests, and busy meanwhile', async () => {
      const asked: Array<Array<number>> = []
      let answer = () => {}
      const gate = new Promise<void>((resolve) => (answer = resolve))
      api.on['GET /v1/orders/details'] = async (_body, query) => {
        const part = query.getAll('ids').map(Number)
        asked.push(part)
        if (part.includes(130)) await gate // The first part answers last.
        return { items: part.map(detail) }
      }
      const print = await press()
      expect(print).toHaveProperty('disabled', true)
      expect(asked).toHaveLength(4)
      answer()
      await waitFor(() => expect(printed).toHaveBeenCalledOnce())
      expect(printed.mock.results[0].value).toEqual(ids.map((id) => `Đơn hàng #${id}`))
      expect(asked.map((part) => part.length)).toEqual([25, 25, 25, 25, 25, 5])
      expect(print).toHaveProperty('disabled', false)
    })

    it('or nothing at all when a part fails', async () => {
      api.on['GET /v1/orders/details'] = (_body, query) => {
        const part = query.getAll('ids').map(Number)
        return part.includes(1) ? problem(500, 'Hỏng rồi.') : { items: part.map(detail) }
      }
      const print = await press()
      await screen.findByText('Hỏng rồi.')
      expect(print).toHaveProperty('disabled', false)
      expect(document.querySelector('.print-sheets')).toBeNull()
      expect(printed).not.toHaveBeenCalled()
    })
  })

  it('ship several orders at once and keep those that were refused', async () => {
    const waiting = (id: number, customer: string) => ({
      ...orderRow(id),
      customer,
      fulfillmentStatus: 'unfulfilled',
    })
    api.on['GET /v1/orders'] = () => page([waiting(1, 'Mai'), waiting(2, 'An'), orderRow(3)])
    const answers = [[null, 'Không còn gì để giao.'], [null]]
    api.on['POST /v1/orders/batch/shipments'] = (body) => {
      const { items } = body as { items: Array<{ orderId: number }> }
      const errors = answers.shift() ?? []
      return { results: items.map(({ orderId }, i) => ({ orderId, error: errors[i] })) }
    }
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    expect(router.state.location.pathname).toBe('/orders')
    await screen.findByText('Đã chọn 3 đơn')
    await user.click(await button('Giao hàng (2)'))

    const dialog = await screen.findByRole('dialog', { name: 'Giao 2 đơn hàng' })
    await user.type(within(dialog).getByLabelText('Đơn vị vận chuyển'), 'GHN')
    await user.type(within(dialog).getByLabelText('Mã vận đơn #1001, Mai'), 'G1')
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận đã gửi' }))
    await within(dialog).findByText('Không còn gì để giao.')
    expect(within(dialog).queryByLabelText('Mã vận đơn #1001, Mai')).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('Đã gửi 2 đơn.')
    expect(screen.queryByText('Đã chọn 3 đơn')).toBeNull()
    expect(api.sent('POST')).toEqual([
      {
        key: expect.any(String),
        carrier: 'GHN',
        items: [
          { orderId: 1, trackingNumber: 'G1' },
          { orderId: 2, trackingNumber: '' },
        ],
      },
      { key: expect.any(String), carrier: 'GHN', items: [{ orderId: 2, trackingNumber: '' }] },
    ])
  })

  it('say which orders are not paid though they should be first, and can leave them out', async () => {
    const waiting = (id: number, gateway: string, balance: number) => ({
      ...orderRow(id),
      fulfillmentStatus: 'unfulfilled',
      gateway,
      balance,
    })
    api.on['GET /v1/orders'] = () =>
      page([
        waiting(1, 'bank_transfer', -330_000),
        waiting(2, 'bank_transfer', 0),
        waiting(3, 'cod', -330_000),
      ])
    api.on['POST /v1/orders/batch/shipments'] = () => ({
      results: [2, 3].map((orderId) => ({ orderId, error: null })),
    })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Giao hàng (3)'))
    const dialog = within(await screen.findByRole('dialog', { name: 'Giao 3 đơn hàng' }))
    dialog.getByText(/^1 đơn khách chọn trả trước/)
    expect(dialog.getAllByText(/^Chuyển khoản, chưa nhận 330\.000/)).toHaveLength(1)

    await user.click(dialog.getByRole('button', { name: 'Để lại 1 đơn đó' }))
    await screen.findByRole('dialog', { name: 'Giao 2 đơn hàng' })
    expect(dialog.queryByText(/chọn trả trước|chưa nhận/)).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Xác nhận đã gửi' }))
    await screen.findByText('Đã gửi 2 đơn.')
    expect(api.sent('POST')).toMatchObject([{ items: [{ orderId: 2 }, { orderId: 3 }] }])
  })

  it('can show only those with one way to pay', async () => {
    const asked: Array<string | null> = []
    api.on['GET /v1/payment-gateways'] = gateway('stripe', 'Stripe')
    api.on['GET /v1/orders'] = (_body, query) => {
      asked.push(query.get('gateway'))
      return page([orderRow(1)])
    }
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    await user.click(await button('Thêm bộ lọc'))
    await choose(user, await screen.findByLabelText('Cách trả'), 'Stripe')
    await waitFor(() => expect(asked.at(-1)).toBe('stripe'))
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('link', { name: /^Bỏ lọc Cách trả: Stripe/ }))
    await waitFor(() => expect(router.state.location.search).toEqual({}))
  })

  it('record what each order has to pay now: nothing for a parcel that is still to come', async () => {
    const owes = { financialStatus: 'pending', balance: -330_000 }
    api.on['GET /v1/orders'] = () =>
      page([
        { ...orderRow(1), ...owes },
        { ...orderRow(2), ...owes, arrivedDue: 200_000 },
      ])
    api.on['POST /v1/orders/batch/payments'] = () => ({
      results: [1, 2].map((orderId) => ({ orderId, error: null })),
    })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Ghi nhận thanh toán (2)'))
    await screen.findByText(/Thêm 130\.000.*khi phần còn lại tới nơi/)
    await user.click(await button(/Đã nhận 530\.000/))
    await waitFor(() =>
      expect(api.sent('POST')).toMatchObject([
        {
          items: [
            { orderId: 1, amount: 330_000 },
            { orderId: 2, amount: 200_000 },
          ],
        },
      ]),
    )
  })

  it('keep each tracking number with its order, after a paste and a refusal too', async () => {
    const waiting = [1, 2, 3, 4].map((id) => ({
      ...orderRow(id),
      fulfillmentStatus: 'unfulfilled',
    }))
    api.on['GET /v1/orders'] = () => page(waiting)
    const refused = new Map([
      [2, 'Không còn gì để giao.'],
      [4, 'Đơn đã hủy.'],
    ])
    api.on['POST /v1/orders/batch/shipments'] = (body) => ({
      results: (body as { items: Array<{ orderId: number }> }).items.map(({ orderId }) => ({
        orderId,
        error: refused.get(orderId) ?? null,
      })),
    })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Giao hàng (4)'))
    const box = (id: number) => screen.getByLabelText<HTMLInputElement>(`Mã vận đơn #100${id}, Mai`)
    const sent = () => api.sent('POST') as Array<{ key: string; items: Array<unknown> }>

    await screen.findByRole('dialog', { name: 'Giao 4 đơn hàng' })
    await user.click(box(1))
    await user.paste(' G1 ')
    await user.tab()
    expect(document.activeElement).toBe(box(2))
    await user.keyboard('G2')
    await user.type(box(4), 'G4')
    await user.type(box(2), '{Backspace}9')
    expect([1, 2, 3, 4].map((id) => box(id).value)).toEqual([' G1 ', 'G9', '', 'G4'])
    await user.click(await button('Xác nhận đã gửi'))

    // Those that worked leave, and the reasons are at the right orders.
    await screen.findByText('Không còn gì để giao.')
    expect(screen.queryByLabelText('Mã vận đơn #1001, Mai')).toBeNull()
    expect(box(2).closest('li')?.textContent).toContain('Không còn gì để giao.')
    expect(box(4).closest('li')?.textContent).toContain('Đơn đã hủy.')
    expect([box(2).value, box(4).value]).toEqual(['G9', 'G4'])

    refused.delete(2)
    await user.type(box(2), '0')
    expect(box(2).closest('li')?.textContent).toContain('Không còn gì để giao.')
    await user.click(await button('Thử lại'))
    await waitFor(() => expect(screen.queryByLabelText('Mã vận đơn #1002, Mai')).toBeNull())
    expect(box(4).closest('li')?.textContent).toContain('Đơn đã hủy.')
    expect(sent().map(({ items }) => items)).toEqual([
      [
        { orderId: 1, trackingNumber: 'G1' },
        { orderId: 2, trackingNumber: 'G9' },
        { orderId: 3, trackingNumber: '' },
        { orderId: 4, trackingNumber: 'G4' },
      ],
      [
        { orderId: 2, trackingNumber: 'G90' },
        { orderId: 4, trackingNumber: 'G4' },
      ],
    ])
    expect(sent()[1].key).toBe(sent()[0].key)

    // Opened again it starts empty.
    await user.click(await button('Đóng'))
    await user.click(await button('Giao hàng (4)'))
    await screen.findByRole('dialog', { name: 'Giao 4 đơn hàng' })
    expect([1, 2, 3, 4].map((id) => box(id).value)).toEqual(['', '', '', ''])
    expect(box(4).closest('li')?.textContent).not.toContain('Đơn đã hủy.')
  })

  it('show what is in an order, and go on to the next one from its page', async () => {
    api.on['GET /v1/orders'] = () => page([orderRow(1), orderRow(2)])
    api.on['GET /v1/orders/2'] = () => ({ ...order, id: 2, number: '#1002' })
    const user = userEvent.setup()
    const { router } = await openApp('/orders?financial=paid')
    await user.click(await button('Xem 2 sản phẩm của #1001'))
    const popover = await screen.findByRole('dialog', { name: 'Sản phẩm trong #1001' })
    await within(popover).findByText('Shirt, M')
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('link', { name: '#1001' }))
    expect(screen.queryByRole('link', { name: 'Đơn trước' })).toBeNull()
    await user.click(await screen.findByRole('link', { name: 'Đơn tiếp theo' }))
    await screen.findByRole('heading', { name: '#1002' })
    await user.click(await button('Quay lại'))
    await screen.findByRole('checkbox', { name: 'Chọn #1001' })
    expect(router.state.location.search).toMatchObject({ financial: 'paid' })
  })

  it('say at a quick look how much was off the products that are still in an order', async () => {
    const shirts = { ...order.lines[0], quantity: 3, removed: 1, discount: 20_000 }
    api.on['GET /v1/orders'] = () => page([orderRow(1)])
    api.on['GET /v1/orders/1'] = () => ({ ...order, lines: [shirts] })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await button('Xem nhanh #1001'))
    const panel = await screen.findByRole('dialog', { name: '#1001' })
    expect((await within(panel).findByText(/^Giảm/)).textContent).toMatch(/^Giảm 13\.333/)
  })

  it('have a tab for each thing to do, with its number of orders', async () => {
    const asked: Array<string> = []
    api.on['GET /v1/orders/counts'] = () => ({ ...noCounts, shipping: 12, inTransit: 1200 })
    api.on['GET /v1/orders'] = (_body, query) => {
      asked.push(`${query.get('needs')} ${query.get('delivery')} ${query.get('financial')}`)
      return page([orderRow(1)])
    }
    const user = userEvent.setup()
    const { router } = await openApp('/orders?q=mai&financial=paid&sort=total&page=1')
    const tabs = within(
      await screen.findByRole('navigation', { name: 'Đơn hàng theo việc cần làm' }),
    )
    const open = () => tabs.getAllByRole('link', { current: true }).map((tab) => tab.textContent)
    expect(open()).toEqual(['Tất cả'])

    // A tab shows what its number counts, so the filters of the last one go.
    await user.click(await tabs.findByRole('link', { name: /Chờ giao\s*12/ }))
    await waitFor(() => expect(asked).toContain('shipping null null'))
    expect(router.state.location.search).toEqual({ needs: 'shipping', sort: 'total' })
    expect(open()).toEqual(['Chờ giao12'])

    await user.click(tabs.getByRole('link', { name: /Đang giao\s*1\.200/ }))
    await waitFor(() => expect(asked).toContain('null in_transit null'))
    expect(open()).toEqual(['Đang giao1.200'])
    expect(screen.queryByRole('link', { name: /^Bỏ lọc/ })).toBeNull()
  })

  it('show the filters that are on, and take them away one by one or all at once', async () => {
    api.on['GET /v1/orders'] = () => page([orderRow(1)])
    const user = userEvent.setup()
    const { router } = await openApp(
      '/orders?needs=payment&state=open&delivery=refused&from=2026-12-01&to=2026-12-25',
    )
    await screen.findByRole('link', { name: 'Bỏ lọc Ngày đặt: 01/12/2026 đến 25/12/2026' })
    await user.click(screen.getByRole('link', { name: 'Bỏ lọc Trạng thái: Đang mở' }))
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('state'))
    expect(router.state.location.search).toMatchObject({ delivery: 'refused', from: '2026-12-01' })

    await user.click(await button('Thêm bộ lọc'))
    const popover = await screen.findByRole('dialog', { name: 'Bộ lọc' })
    await choose(user, within(popover).getByLabelText('Thanh toán'), 'Đã thanh toán')
    await screen.findByRole('link', { name: 'Bỏ lọc Thanh toán: Đã thanh toán' })
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('link', { name: 'Xóa bộ lọc' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Bỏ lọc/ })).toBeNull())
    expect(router.state.location.search).toMatchObject({ needs: 'payment' })
  })

  it('are cards on a phone, with the filters behind a button', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    api.on['GET /v1/orders'] = () => page([orderRow(1)])
    const user = userEvent.setup()
    const { router } = await openApp('/orders?needs=payment')
    const cards = await screen.findByRole('list', { name: 'Đơn hàng' })
    expect(screen.queryByRole('table')).toBeNull()
    expect(cards.textContent).toContain('Mai')

    await user.click(await button('Bộ lọc'))
    const drawer = await screen.findByRole('dialog', { name: 'Bộ lọc' })
    await user.click(within(drawer).getByRole('link', { name: 'Đang mở' }))
    await user.click(await within(drawer).findByRole('button', { name: 'Xem kết quả' }))
    await button('Bộ lọc (1)')
    await choose(user, screen.getByLabelText('Sắp xếp'), 'Tổng cộng, giảm dần')
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        needs: 'payment',
        state: 'open',
        sort: 'total',
      }),
    )

    await user.click(within(screen.getByRole('list', { name: 'Đơn hàng' })).getByText('Mai'))
    await screen.findByRole('heading', { name: '#1001' })
  })

  it("start a customer's orders with the newest", async () => {
    let asked = ''
    api.on['GET /v1/customer-groups'] = () => page([])
    api.on['GET /v1/customers/1'] = () => customer
    api.on['GET /v1/orders'] = (_body, query) => {
      asked = `${query.get('customerId')} ${query.get('sort')} ${query.get('dir')}`
      return page([orderRow(2), orderRow(1)])
    }
    await openApp('/customers/1')
    await screen.findByRole('link', { name: '#1002' })
    expect(asked).toBe('1 createdAt desc')
  })
})

describe('from any page', () => {
  it('Ctrl+K finds an order by the phone number of the customer', async () => {
    let asked: string | null = null
    api.on['GET /v1/products'] = () => page([])
    api.on['GET /v1/customers'] = () => page([])
    api.on['GET /v1/orders/counts'] = () => ({ ...noCounts, shipping: 12 })
    api.on['GET /v1/orders'] = (_body, query) => {
      asked = query.get('q')
      return page([orderRow(1)])
    }
    const user = userEvent.setup()
    await openApp('/products')
    await screen.findByRole('link', { name: /12 đơn chờ giao/ })
    await user.keyboard('{Control>}k{/Control}')
    const box = await screen.findByRole('combobox', { name: 'Tìm đơn hàng, sản phẩm, khách hàng' })
    await user.type(box, 'ban hang')
    await screen.findByRole('option', { name: 'Kênh bán hàng' })
    await user.clear(box)
    await user.type(box, '0900 000 000')
    await screen.findByRole('option', { name: /#1001, Mai/ })
    expect(asked).toBe('0900 000 000')
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { name: '#1001' })
  })
})

it('skips the menu with the first Tab', async () => {
  api.on['GET /v1/orders'] = () => page([])
  const user = userEvent.setup()
  const { router } = await openApp('/orders?q=mai')
  await screen.findByRole('heading', { name: 'Đơn hàng' })
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Đến nội dung chính' }))
  await user.keyboard('{Enter}')
  expect(document.activeElement).toBe(screen.getByRole('main'))
  expect(router.state.location.href).toBe('/orders?q=mai')
})
