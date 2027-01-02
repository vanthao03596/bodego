import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Order } from '../features/orders/model'
import { button, choose, gateway, openApp, page, staff } from './app'
import { inTwoParcels, more, openReturn, order, ordersApi, parcel, shirt } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

describe('an order', () => {
  it('gives a payment link when the shop has a gateway', async () => {
    const user = userEvent.setup()
    const url = 'https://shop.example/pay/abc'
    api.on['GET /v1/payment-gateways'] = gateway('fake', 'Fake', true)
    api.on['POST /v1/orders/1/payment-link'] = () => ({ url })
    await openApp('/orders/1')
    await user.click(await button('Link thanh toán'))
    const dialog = await screen.findByRole('dialog', { name: 'Link thanh toán' })
    expect(within(dialog).getByLabelText('Địa chỉ')).toHaveProperty('value', url)
    await user.click(within(dialog).getByRole('button', { name: 'Sao chép link' }))
    await screen.findByText('Đã sao chép link thanh toán.')
    expect(await navigator.clipboard.readText()).toBe(url)
  })

  it('says what a customer reads who reads something else than the shop', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/payment-gateways'] = gateway('fake', 'Fake', true)
    api.on['POST /v1/orders/1/payment-link'] = () => ({ url: 'https://shop.example/pay/abc' })
    api.on['PATCH /v1/orders/1'] = (body) => ({ ...order, ...(body as Partial<Order>) })
    await openApp('/orders/1')
    await user.click(await button('Sửa liên hệ, địa chỉ và ghi chú'))
    expect(screen.queryByText('Ngôn ngữ của khách', { selector: 'h3' })).toBeNull()
    const dialog = within(await screen.findByRole('dialog'))
    await choose(user, dialog.getByLabelText('Ngôn ngữ của khách'), 'Tiếng Anh')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    const title = await screen.findByText('Ngôn ngữ của khách', { selector: 'h3' })
    expect(title.nextElementSibling?.textContent).toBe('Tiếng Anh')
    expect(api.sent('PATCH')[0]).toEqual({ language: 'en' })
    await user.click(await button('Link thanh toán'))
    await screen.findByText(/Khách thấy trang thanh toán bằng tiếng Anh\.$/)
  })

  it('has no payment link without a gateway', async () => {
    await openApp('/orders/1')
    await button('Giao hàng')
    await waitFor(() =>
      expect(api.requests.some(({ path }) => path === '/v1/payment-gateways')).toBe(true),
    )
    expect(screen.queryByRole('button', { name: 'Link thanh toán' })).toBeNull()
  })

  it('records a payment for what is still owed', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/payments'] = () => ({
      ...order,
      financialStatus: 'paid',
      paid: 330_000,
      balance: 0,
    })
    await openApp('/orders/1')
    await more(user, 'Ghi nhận thanh toán')
    const dialog = await screen.findByRole('dialog', { name: 'Ghi nhận thanh toán' })
    await choose(user, within(dialog).getByLabelText('Hình thức'), 'Chuyển khoản')
    await user.click(within(dialog).getByRole('button', { name: 'Ghi nhận thanh toán' }))

    await screen.findByText('Đã thanh toán')
    await user.click(await button('Thao tác khác'))
    expect(screen.queryByRole('menuitem', { name: 'Ghi nhận thanh toán' })).toBeNull()
    expect(api.sent('POST')[0]).toEqual({
      key: expect.any(String),
      amount: 330_000,
      gateway: 'bank_transfer',
    })
  })

  it('ships part of it, and never more than there is', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/fulfillments'] = () => order
    await openApp('/orders/1')
    await user.click(await button('Giao hàng'))
    const quantity = await screen.findByRole('textbox', { name: 'Shirt, M' })
    const ship = await button('Xác nhận đã gửi')

    await user.clear(quantity)
    await user.type(quantity, '3')
    expect(ship).toHaveProperty('disabled', true)
    await user.clear(quantity)
    await user.type(quantity, '1')
    await user.click(ship)

    await screen.findByText('Đã xác nhận gửi hàng.')
    expect(api.sent('POST')[0]).toMatchObject({
      fulfillmentOrderId: 21,
      items: [{ fulfillmentOrderLineId: 31, quantity: 1 }],
    })
  })

  const choosing = (chosen: string): Order => ({
    ...order,
    transactions: [{ ...inTwoParcels.transactions[0], amount: 330_000, gateway: chosen }],
  })

  it('says that the money of a transfer has not come, also when it is shipped', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => choosing('bank_transfer')
    await openApp('/orders/1')
    await screen.findByText('Cách trả: Chuyển khoản')
    await more(user, 'Giao hàng')
    const said = await screen.findByText(/^Khách chọn trả trước/)
    expect(said.textContent).toMatch(/\(Chuyển khoản\) nhưng shop chưa nhận được 330\.000/)
  })

  it('ships without a word about money that comes with the parcel', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => choosing('cod')
    await openApp('/orders/1')
    await screen.findByText('Cách trả: Thu hộ (COD)')
    await user.click(await button('Giao hàng'))
    await button('Xác nhận đã gửi')
    expect(screen.queryByText(/^Khách chọn trả trước/)).toBeNull()
  })

  it('says which emails the customer got, and which not', async () => {
    const email = (id: number, type: string, about: string) => ({
      id,
      type,
      actor: null,
      payload: { event: 1, about, to: 'mai@example.com' },
      createdAt: '2026-01-02T00:00:00Z',
    })
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      events: [
        email(3, 'order_email_failed', 'order_fulfillment_success'),
        email(2, 'order_email_sent', 'order_placed'),
      ],
    })
    await openApp('/orders/1')
    await screen.findByText('Đã gửi email xác nhận đơn tới mai@example.com')
    expect(screen.getByText(/^Không gửi/).textContent).toBe(
      'Không gửi được email báo đã gửi hàng tới mai@example.com',
    )
  })

  it('says what the customer reads about a cancelled order, if they get an email', async () => {
    const user = userEvent.setup()
    const shown = { ...order, email: 'mai@example.com' }
    api.on['GET /v1/orders/1'] = () => shown
    api.on['POST /v1/orders/1/cancel'] = () => shown
    await openApp('/orders/1')
    await more(user, 'Hủy đơn')
    await screen.findByText('Khách nhận email báo hủy đơn, có ghi lý do này.')
    await choose(user, screen.getByLabelText('Lý do'), 'Nghi ngờ gian lận')
    await screen.findByText('Khách nhận email báo hủy đơn, không ghi lý do này.')
    await user.click(await button('Hủy đơn'))
    await screen.findByText('Đã hủy đơn #1001.')
    expect(api.sent('POST')[0]).toEqual({ reason: 'fraud', restock: true })
  })

  it('promises no email to a customer without an address', async () => {
    const user = userEvent.setup()
    await openApp('/orders/1')
    await more(user, 'Hủy đơn')
    await screen.findByLabelText('Lý do')
    await waitFor(() =>
      expect(api.requests.some(({ path }) => path === '/v1/orders/emails')).toBe(true),
    )
    expect(screen.queryByText(/^Khách nhận email/)).toBeNull()
  })

  it('says who took money off it, for what and why', async () => {
    const discount = { title: '', code: null, amount: 20_000, staff: null, lineId: null }
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      discounts: [
        { ...discount, title: 'Mười', code: 'TEN' },
        { ...discount, title: 'Khách quen', staff: 'Lan' },
        { ...discount, staff: 'Minh', lineId: order.lines[0].id },
      ],
    })
    await openApp('/orders/1')
    await screen.findByText('Mười (TEN)')
    expect(screen.getByText('Khách quen').parentElement?.textContent).toMatch(/^Lan bớt/)
    screen.getByText(/^Minh bớt cho Shirt/)
  })

  it('says how much each product was reduced, and divides it over its parcels', async () => {
    const shirts = { ...order.lines[0], quantity: 3, discount: 20_000, removed: 1 }
    const hat = { ...order.lines[0], id: 12, title: 'Hat', variantTitle: null, quantity: 1 }
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      lines: [shirts, hat],
      fulfillmentOrders: [
        {
          ...order.fulfillmentOrders[0],
          lines: [
            { id: 31, lineId: 11, remaining: 1, worth: 150_000 },
            { id: 32, lineId: 12, remaining: 1, worth: 150_000 },
          ],
        },
      ],
      fulfillments: [{ ...parcel, lines: [{ ...parcel.lines[0], quantity: 1 }] }],
    })
    await openApp('/orders/1')
    const off = (await screen.findAllByText(/^Giảm [\d.]+/)).map(
      (text) => `${text.closest('li')?.querySelector('p')?.textContent}: ${text.textContent}`,
    )
    // Together 20.000, and nothing beside the hat.
    expect(off).toEqual([
      expect.stringMatching(/^Shirt, M: Giảm 6\.666/),
      expect.stringMatching(/^Shirt, M: Giảm 6\.667/),
      expect.stringMatching(/^Shirt, M: Giảm 6\.667/),
    ])
  })

  it('says under each parcel what came back from it', async () => {
    const [line] = parcel.lines
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      fulfillmentOrders: [],
      fulfillments: [
        { ...parcel, lines: [{ ...line, quantity: 1, returned: 1 }] },
        { ...parcel, id: 52, name: '#1001-F2', lines: [{ ...line, quantity: 1 }] },
      ],
    })
    await openApp('/orders/1')
    const back = await screen.findAllByText('Khách đã trả 1')
    expect(back.map((text) => text.closest('section')?.querySelector('h3')?.textContent)).toEqual([
      'Kiện hàng #1001-F1',
    ])
  })

  it('shows a viewer the order without the buttons', async () => {
    api.signedIn = staff(9, 'Vera', 'viewer')
    await openApp('/orders/1')
    await screen.findByRole('heading', { name: '#1001' })
    for (const name of ['Giao hàng', 'Thao tác khác', 'Sửa liên hệ, địa chỉ và ghi chú']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
  })
})

describe('the profit of an order', () => {
  const costs = (unitCost: number | null) => ({
    ...order,
    profit: { goods: 300_000, cost: unitCost && unitCost * 2 },
    lines: [{ ...order.lines[0], unitCost }],
  })

  it('is what the products leave after their cost', async () => {
    api.on['GET /v1/orders/1'] = () => costs(90_000)
    await openApp('/orders/1')
    const row = (await screen.findByText('Lãi gộp (40%)')).parentElement
    expect(row?.textContent).toContain('120.000')
    screen.getByText(/^Giá vốn 90\.000/)
  })

  it('leaves out the VAT that is part of the prices', async () => {
    api.on['GET /v1/orders/1'] = () => ({ ...costs(90_000), taxTotal: 30_000, taxIncluded: true })
    await openApp('/orders/1')
    const row = (await screen.findByText('Trong đó thuế VAT')).parentElement
    expect(row?.textContent).toContain('30.000')
    expect(row?.previousElementSibling?.textContent).toMatch(/^Tổng cộng330\.000/)
    screen.getByText(/hàng trả và VAT/)
  })

  it("isn't known without every cost", async () => {
    api.on['GET /v1/orders/1'] = () => costs(null)
    await openApp('/orders/1')
    await screen.findByText('Lãi của đơn')
    screen.getByText('Chưa có giá vốn')
    expect(screen.queryByText(/^Lãi gộp/)).toBeNull()
  })

  it('is left out for people who may not see costs', async () => {
    await openApp('/orders/1')
    await screen.findByText('Thanh toán')
    expect(screen.queryByText('Lãi của đơn')).toBeNull()
    expect(screen.queryByText(/giá vốn/i)).toBeNull()
  })
})

describe('the next step', () => {
  it('is the money first when the customer transfers it', async () => {
    const pending = { id: 1, kind: 'sale', status: 'pending', amount: 330_000, createdAt: '' }
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      transactions: [{ ...pending, gateway: 'bank_transfer', createdAt: order.createdAt }],
    })
    await openApp('/orders/1')
    // Any later step is only in the menu.
    expect(await button('Ghi nhận thanh toán')).toBeTruthy()
  })

  it('is archiving once everything is done', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({ ...order, fulfillmentOrders: [], balance: 0 })
    api.on['POST /v1/orders/1/archive'] = () => order
    await openApp('/orders/1')
    await user.click(await button('Lưu trữ'))
    await screen.findByText('Đã lưu trữ.')
    expect(api.sent('POST')[0]).toEqual({ archived: true })
  })

  it('prints a packing slip with the money to collect', async () => {
    const user = userEvent.setup()
    const print = vi.fn<() => void>(() => {
      const slip = document.querySelector('.print-sheets')?.textContent
      expect(slip).toContain('#1001')
      expect(slip).toContain('Shirt, M')
      expect(slip).toMatch(/Khách còn phải trả: 330\.000/)
      window.dispatchEvent(new Event('afterprint'))
    })
    vi.stubGlobal('print', print)
    await openApp('/orders/1')
    await more(user, 'In phiếu giao hàng')
    await waitFor(() => expect(print).toHaveBeenCalledOnce())
    await waitFor(() => expect(document.querySelector('.print-sheets')).toBeNull())
  })
})

/** What is on each page that pressing "In phiếu giao hàng" prints. */
async function printed() {
  const pages: Array<string> = []
  vi.stubGlobal('print', () => {
    pages.push(...[...document.querySelectorAll('.print-sheet')].map((one) => one.textContent))
    window.dispatchEvent(new Event('afterprint'))
  })
  await openApp('/orders/1')
  await more(userEvent.setup(), 'In phiếu giao hàng')
  await waitFor(() => expect(pages).not.toHaveLength(0))
  return pages
}

describe('an order from two locations', () => {
  const [shirts, hat] = inTwoParcels.fulfillmentOrders
  const gone = {
    ...shirts,
    parcel: null,
    due: 0,
    lines: [{ ...shirts.lines[0], remaining: 0, worth: 0 }],
  }
  /** The shirts have arrived, and nobody noted the money yet. */
  const half: Order = {
    ...inTwoParcels,
    arrivedDue: 330_000,
    fulfillmentOrders: [gone, hat],
    fulfillments: [{ ...parcel, due: 330_000 }],
  }

  it('has a packing slip for each parcel, with its own items and money', async () => {
    api.on['GET /v1/orders/1'] = () => inTwoParcels
    const pages = await printed()
    expect(pages).toHaveLength(2)
    expect(pages[0]).toMatch(
      /Kiện 1\/2Gửi từ Warehouse.*Shirt, M2Những món khác.*Thu hộ kiện này: 330\.000/s,
    )
    expect(pages[0]).not.toContain('Hat')
    expect(pages[1]).toMatch(/Kiện 2\/2Gửi từ Shop.*Hat1Những món khác.*Thu hộ kiện này: 100\.000/s)
    expect(pages[1]).not.toContain('Shirt')
  })

  it('only prints what still waits, and says when there is nothing to collect for it', async () => {
    api.on['GET /v1/orders/1'] = () => ({
      ...half,
      fulfillmentOrders: [
        gone,
        { ...hat, due: 0 },
        // A gift card goes along.
        {
          ...hat,
          id: 23,
          deliveryMethod: 'none',
          parcel: null,
          due: 0,
          lines: [{ ...hat.lines[0], id: 33, lineId: 11 }],
        },
      ],
    })
    const pages = await printed()
    expect(pages).toHaveLength(1)
    expect(pages[0]).toMatch(/Kiện 2\/2.*Shirt, M1Hat1.*Kiện này không thu tiền$/s)
  })

  it('prints every parcel again once they all left', async () => {
    api.on['GET /v1/orders/1'] = () => ({
      ...half,
      fulfillmentOrders: [
        gone,
        { ...gone, id: 22, location: 'Shop', lines: [{ ...gone.lines[0], id: 32, lineId: 12 }] },
      ],
      fulfillments: [
        { ...parcel, due: 0 },
        {
          ...parcel,
          id: 52,
          name: '#1001-F2',
          parcel: 2,
          due: 100_000,
          lines: [{ ...parcel.lines[0], fulfillmentOrderLineId: 32, lineId: 12, quantity: 1 }],
        },
      ],
    })
    const pages = await printed()
    expect(pages.map((one) => /Gửi từ (\w+?)Người/.exec(one)?.[1])).toEqual(['Warehouse', 'Shop'])
    expect(pages[1]).toContain('Thu hộ kiện này: 100.000')
  })

  it('says what to collect for each parcel, and takes the payment of the one that arrived', async () => {
    api.on['GET /v1/orders/1'] = () => half
    api.on['POST /v1/orders/1/payments'] = () => half
    const user = userEvent.setup()
    await openApp('/orders/1')
    await screen.findByText(/Kiện 1\/2, đã giao nhưng chưa thu 330\.000/)
    screen.getByText(/Kiện 2\/2, thu 100\.000.*khi giao/)
    await more(user, 'Ghi nhận thanh toán')
    await screen.findByText(/Kiện đã giao: 330\.000.*Cả đơn còn phải thu 430\.000/)
    await user.click(await button('Ghi nhận thanh toán'))
    await waitFor(() =>
      expect(api.sent('POST')).toEqual([expect.objectContaining({ amount: 330_000 })]),
    )
  })
})

it('prints a packing slip in the language of the customers', async () => {
  const region = api.on['GET /v1/regional-settings'] as () => object
  api.on['GET /v1/regional-settings'] = () => ({ ...region(), language: 'en' })
  const print = vi.fn<() => string | null | undefined>(
    () => document.querySelector('.print-sheets')?.textContent,
  )
  vi.stubGlobal('print', print)
  await openApp('/orders/1')
  await more(userEvent.setup(), 'In phiếu giao hàng')
  await waitFor(() => expect(print).toHaveBeenCalledOnce())
  expect(print.mock.results[0].value).toMatch(/^Packing slipOrder #1001.*Still to pay: 330\.000/s)
})

describe('a parcel on its way', () => {
  const shipped = (deliveryStatus: string): Order => ({
    ...order,
    fulfillmentStatus: 'fulfilled',
    deliveryStatus,
    fulfillmentOrders: [],
    fulfillments: [{ ...parcel, deliveryStatus }],
  })
  const path = 'POST /v1/orders/1/fulfillments/51/delivery'

  it('arrives', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => shipped('in_transit')
    api.on[path] = () => shipped('delivered')
    await openApp('/orders/1')
    expect(await screen.findAllByText('Đang giao')).toHaveLength(2) // The order and the parcel.
    await user.click(await button('Khách đã nhận'))
    await screen.findByText('#1001-F1: khách đã nhận.')
    expect(api.sent('POST')[0]).toEqual({
      status: 'delivered',
    })
    expect(screen.queryByRole('button', { name: 'Khách đã nhận' })).toBeNull()
  })

  it('is refused only after asking', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => shipped('in_transit')
    api.on[path] = () => shipped('refused')
    await openApp('/orders/1')
    await user.click(await button('Thao tác với #1001-F1'))
    await user.click(await screen.findByRole('menuitem', { name: 'Khách không nhận' }))
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Khách không nhận #1001-F1?',
    })
    expect(api.sent('POST')).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Khách không nhận' }))
    await screen.findByText('#1001-F1: khách không nhận.')
    expect(api.sent('POST')[0]).toEqual({
      status: 'refused',
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('that was refused is taken back before any money', async () => {
    api.on['GET /v1/orders/1'] = () => ({
      ...shipped('refused'),
      balance: -330_000,
      returns: [openReturn],
    })
    await openApp('/orders/1')
    expect(await button('Nhận hàng trả #1001-R1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ghi nhận thanh toán' })).toBeNull()
  })
})

describe('changes to a placed order', () => {
  beforeEach(() => {
    api.on['GET /v1/variants'] = () => page([shirt])
  })

  it('adds an item', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/items'] = () => order
    await openApp('/orders/1')
    await more(user, 'Thêm sản phẩm')
    const dialog = await screen.findByRole('dialog', { name: 'Thêm sản phẩm' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Thêm sản phẩm' }))
    await screen.findByText('Đã thêm sản phẩm.')
    expect(api.sent('POST')[0]).toEqual({
      key: expect.any(String),
      variantId: 5,
      quantity: 1,
    })
  })

  it('sends only the details that changed', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/orders/1'] = (body) => ({ ...order, ...(body as Partial<Order>) })
    await openApp('/orders/1')
    await user.click(await button('Sửa liên hệ, địa chỉ và ghi chú'))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Ghi chú'), 'Ring twice')
    await user.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByText('Ring twice')).toBeTruthy()
    expect(api.sent('PATCH')[0]).toEqual({
      note: 'Ring twice',
    })
  })

  it('approves a return that a customer asked for on the website', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      returns: [{ ...openReturn, status: 'requested', online: true }],
    })
    api.on['POST /v1/orders/1/returns/41/approve'] = () => ({ ...order, returns: [openReturn] })
    await openApp('/orders/1')
    await screen.findByText('Khách gửi từ trang bán hàng lúc 07:00 04/01/2026')
    expect(screen.queryByRole('button', { name: 'Nhận hàng' })).toBeNull()
    // Whoever declines it is told who reads the reason.
    await user.click(await button('Từ chối'))
    await screen.findByText('Khách đọc được lý do này ở trang đơn hàng.')
    await user.click(await button('Hủy'))
    await user.click(await button('Duyệt'))
    const dialog = await screen.findByRole('dialog', { name: 'Duyệt #1001-R1?' })
    const fee = within(dialog).getByRole('textbox', { name: 'Phí gửi trả khách chịu' })
    await user.clear(fee)
    await user.type(fee, '30000')
    await user.click(within(dialog).getByRole('button', { name: 'Duyệt' }))
    await button('Nhận hàng')
    expect(api.sent('POST')[0]).toEqual({
      shippingFee: 30_000,
    })
  })

  it('says so after everything is handed over', async () => {
    const user = userEvent.setup()
    const pickup = { ...order.fulfillmentOrders[0], deliveryMethod: 'pickup' }
    api.on['GET /v1/orders/1'] = () => ({ ...order, fulfillmentOrders: [pickup] })
    api.on['POST /v1/orders/1/fulfillments'] = () => ({
      ...order,
      fulfillmentOrders: [{ ...pickup, lines: [{ ...pickup.lines[0], remaining: 0 }] }],
    })
    await openApp('/orders/1')
    await screen.findByText('Chờ khách nhận tại Warehouse')
    await user.click(await button('Giao cho khách'))
    await user.click(await button('Xác nhận hoàn tất'))
    await screen.findByText('Đã xác nhận hoàn tất.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
