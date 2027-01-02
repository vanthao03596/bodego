import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { SavedDraft } from '../features/orders/model'
import type { Draft } from '../features/orders/api'
import { button, openApp, page, problem, staff } from './app'
import { newOrder, order, ordersApi, quote } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

describe('drafts', () => {
  const saved: SavedDraft = {
    id: '0b6f3f0a-6f0e-4b8e-9d0b-0a4c1f1f7a01',
    draft: true,
    customerId: null,
    customerName: '',
    email: '',
    phone: '0900000000',
    language: 'en',
    address: null,
    billingAddress: null,
    channelId: null,
    pickupLocationId: null,
    shippingMethodId: null,
    paymentMethod: 'cash',
    note: '',
    codes: [],
    lines: [
      {
        variantId: 5,
        productTitle: 'Shirt',
        variantTitle: 'M',
        quantity: 2,
        imageId: null,
        properties: { Name: 'Mai', Note: 'Gift wrap' },
        discount: null,
      },
    ],
    discount: null,
  }
  const path = `/v1/draft-orders/${saved.id}`
  const puts = () => api.requests.filter(({ method }) => method === 'PUT')

  it('go on where they were left', async () => {
    api.on[`GET ${path}`] = () => saved
    api.on[`PUT ${path}`] = () => quote
    await openApp(`/orders/new?draft=${saved.id}`)
    expect(await screen.findByLabelText('Số lượng Shirt, M')).toHaveProperty('value', '2')
    expect(screen.getByLabelText('Ghi chú cho Shirt, M')).toHaveProperty('value', 'Gift wrap')
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    expect(puts()).toHaveLength(1)
    expect(puts()[0].body).toMatchObject({
      phone: '0900000000',
      language: 'en',
      paymentMethod: 'cash',
      lines: [{ variantId: 5, quantity: 2, properties: { Name: 'Mai', Note: 'Gift wrap' } }],
    })
  })

  it('are deleted after asking, and stay deleted', async () => {
    const user = userEvent.setup()
    // As in the API, saving makes a draft that isn't there.
    let stored = true
    api.on[`GET ${path}`] = () => (stored ? saved : problem(404, 'not found'))
    api.on[`PUT ${path}`] = () => {
      stored = true
      return quote
    }
    let refused = true
    api.on[`DELETE ${path}`] = async () => {
      await new Promise((answer) => setTimeout(answer, 50))
      if (refused) return problem(500, 'Máy chủ đang bận.')
      stored = false
      return null
    }
    api.on['GET /v1/draft-orders'] = () => {
      // Back from another window while the list loads, which is when prices are asked for again.
      window.dispatchEvent(new Event('visibilitychange'))
      return page([])
    }
    const { router } = await openApp(`/orders/new?draft=${saved.id}`)
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    await user.click(await button('Xóa'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Xóa đơn nháp này?' })
    await user.click(within(dialog).getByRole('button', { name: 'Xóa' }))
    await within(dialog).findByText('Máy chủ đang bận.')

    refused = false
    await user.click(within(dialog).getByRole('button', { name: 'Xóa' }))
    await screen.findByText('Đã xóa đơn nháp này.')
    expect(router.state.location.pathname).toBe('/drafts')
    expect(stored).toBe(false)
  })

  it('only let staff who may not take money off keep what others took off, or stop it', async () => {
    const user = userEvent.setup()
    const given = { type: 'percentage', value: 1250, reason: 'Khách quen' } as const
    const first = { type: 'fixed', value: 20_000, reason: '' } as const
    api.signedIn = staff(7, 'Grace', ['orders.view', 'orders.edit', 'products.view'])
    const lines = [
      { ...saved.lines[0], discount: first },
      { ...saved.lines[0], properties: null },
    ]
    api.on[`GET ${path}`] = () => ({ ...saved, lines, discount: given })
    api.on[`PUT ${path}`] = () => quote
    await openApp(`/orders/new?draft=${saved.id}`)
    await screen.findByText('Bớt 12,5%: Khách quen')
    screen.getByText(/^Bớt 20\.000.+ mỗi cái$/)
    expect(screen.queryByRole('button', { name: /^Bớt tiền/ })).toBeNull()
    expect(screen.queryByLabelText(/^Lý do bớt/)).toBeNull()
    await waitFor(() => expect(puts()[0].body).toMatchObject({ discount: given }))
    expect((puts()[0].body as Draft).lines.map(({ discount }) => discount)).toEqual([first, null])

    await user.click(await button('Không bớt nữa'))
    await waitFor(() => expect(puts().at(-1)?.body).toMatchObject({ discount: null }))
  })

  it('stay on the abandoned carts when the search is cleared', async () => {
    api.on['GET /v1/draft-orders'] = () => page([])
    await openApp('/drafts?kind=abandoned&q=Mai')
    await screen.findByText('Không có giỏ hàng bỏ dở nào')
    const links = screen.getAllByRole('link', { name: 'Xóa bộ lọc' })
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      links.map(() => '/drafts?kind=abandoned'),
    )
  })

  it("leave a customer's own cart alone and start from a copy", async () => {
    const user = userEvent.setup()
    api.on[`GET ${path}`] = () => ({ ...saved, draft: false })
    api.fallback = (method) => (method === 'PUT' ? quote : undefined)
    await openApp(`/orders/new?draft=${saved.id}`)
    await screen.findByRole('heading', { name: 'Giỏ hàng bỏ dở' })
    expect(await screen.findByLabelText('Số lượng Shirt, M')).toBeTruthy()
    expect(puts()).toHaveLength(0)
    await user.click(await button('Tạo đơn từ giỏ này'))
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    expect(puts()[0].path).toMatch(/^\/v1\/draft-orders\//)
    expect(puts()[0].path).not.toBe(path)
  })
})

describe('a new order', () => {
  const lastDraft = () => api.sent('PUT').at(-1) as Draft

  it('is placed with the total that was on screen', async () => {
    const { user, router } = await newOrder(api, (_draft, path) => {
      // The id in the path is made by the page.
      api.on[`POST ${path}/place`] = () => order
      return quote
    })
    const quantity = screen.getByRole('textbox', { name: 'Số lượng Shirt, M' })
    await user.clear(quantity)
    await user.type(quantity, '2')
    await user.click(await button('Thêm ghi chú cho Shirt, M'))
    await user.type(screen.getByLabelText('Ghi chú cho Shirt, M'), 'For An')
    const place = await button('Đặt hàng')
    await screen.findByText('Để đặt hàng, còn cần số điện thoại hoặc email.')
    expect(place).toHaveProperty('disabled', true)
    await user.type(
      screen.getByLabelText('Số điện thoại', { selector: '[name=phone]' }),
      '0901234567',
    )
    await waitFor(() => expect(place).toHaveProperty('disabled', false))
    await user.click(place)

    await screen.findByRole('heading', { name: '#1001' })
    expect(router.state.location.pathname).toBe('/orders/1')
    expect(api.sent('POST')).toEqual([{ total: 300_000 }])
    expect(lastDraft()).toMatchObject({
      lines: [{ variantId: 5, quantity: 2, properties: { Note: 'For An' } }],
      address: null,
    })
  })

  it('counts a product that is added again, unless the first has a note', async () => {
    const { user, add } = await newOrder(api)
    await add()
    expect(screen.getByLabelText('Số lượng Shirt, M')).toHaveProperty('value', '2')
    await user.click(await button('Thêm ghi chú cho Shirt, M'))
    expect(document.activeElement).toBe(screen.getByLabelText('Ghi chú cho Shirt, M'))
    await user.keyboard('For An')
    await add()
    expect(screen.getAllByLabelText('Số lượng Shirt, M')).toHaveLength(2)
  })

  it('can have money taken off one product and off the whole order', async () => {
    const { user, add } = await newOrder(api, ({ discount, lines }) => ({
      ...quote,
      discountTotal: discount ? 45_000 : 0,
      manualTotal: discount ? 30_000 : 0,
      lines: lines.map(() => quote.lines[0]),
    }))
    await user.click(await button('Bớt tiền cho Shirt, M'))
    // The button is gone, so the focus has to be somewhere else.
    expect(document.activeElement).toBe(screen.getByLabelText('Số tiền bớt mỗi cái'))
    await user.keyboard('20000')
    const line = screen.getByRole('group', { name: 'Bớt tiền cho Shirt, M' })
    await user.type(within(line).getByLabelText(/^Lý do bớt/), 'Hộp móp')
    // The next one may have a good box.
    await add()
    await waitFor(() =>
      expect(lastDraft().lines.map(({ discount }) => discount)).toEqual([
        { type: 'fixed', value: 20_000, reason: 'Hộp móp' },
        null,
      ]),
    )

    await user.click(await button('Bớt tiền cho cả đơn'))
    const whole = within(screen.getByRole('group', { name: 'Bớt tiền cho cả đơn' }))
    // An amount that's typed doesn't become a percentage.
    await user.keyboard('50000')
    await user.click(whole.getByRole('combobox', { name: 'Bớt theo' }))
    await user.click(await screen.findByRole('option', { name: 'Phần trăm' }))
    await user.type(whole.getByLabelText('Phần trăm bớt'), '7,5')
    await waitFor(() =>
      expect(lastDraft().discount).toEqual({ type: 'percentage', value: 750, reason: '' }),
    )
    const row = (await screen.findByText('Nhân viên bớt')).parentElement
    expect(row?.textContent).toContain('30.000')
    expect(row?.previousElementSibling?.textContent).toContain('15.000')

    await user.click(whole.getByRole('button', { name: 'Không bớt nữa' }))
    expect(document.activeElement).toBe(await button('Bớt tiền cho cả đơn'))
    await waitFor(() => expect(lastDraft().discount).toBeNull())
  })

  it('says which product runs short', async () => {
    const { user } = await newOrder(api, ({ lines }) => ({
      ...quote,
      oneLocation: lines[0].quantity <= 9,
    }))
    await screen.findByText(/, còn 9$/)
    const quantity = screen.getByLabelText('Số lượng Shirt, M')
    await user.type(quantity, '0')
    const warning = await screen.findByText('Không đủ hàng: chỉ còn 9 tại một địa điểm.')
    expect(quantity.getAttribute('aria-describedby')).toBe(warning.id)
    expect(screen.queryByText(/nhiều địa điểm/)).toBeNull()
  })

  it('says at once why the API refuses it', async () => {
    const { user } = await newOrder(api, (_draft, path) => {
      api.on[`PUT ${path}`] = () => problem(422, 'Tổng tiền quá lớn.')
      return quote
    })
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    await user.type(screen.getByLabelText('Số lượng Shirt, M'), '000')
    expect(await screen.findByText('Tổng tiền quá lớn.')).toBeTruthy()
  })

  it('says when it ships from several locations', async () => {
    await newOrder(api, () => ({ ...quote, oneLocation: false }))
    expect(await screen.findByText(/sẽ giao từ nhiều địa điểm/)).toBeTruthy()
  })

  it('starts with the cheapest delivery and follows the products until staff choose', async () => {
    const { user } = await newOrder(api, ({ lines, shippingMethodId }) => {
      const many = lines[0].quantity > 1
      return {
        ...quote,
        shippingOptions: [
          { methodId: 1, name: 'Express', price: 50_000 },
          { methodId: 2, name: 'Standard', price: many ? 90_000 : 30_000 },
        ],
        needsShipping: shippingMethodId === null,
      }
    })
    await waitFor(() => expect(lastDraft().shippingMethodId).toBe(2))
    await screen.findByText('Để đặt hàng, còn cần số điện thoại hoặc email và địa chỉ giao hàng.')
    const quantity = screen.getByLabelText('Số lượng Shirt, M')
    await user.type(quantity, '2')
    await waitFor(() => expect(lastDraft().shippingMethodId).toBe(1))

    await user.click(screen.getByRole('radio', { name: /Standard/ }))
    await user.type(quantity, '3')
    await waitFor(() => expect(lastDraft().lines[0].quantity).toBe(123))
    await screen.findByText(/^Đã lưu/)
    expect(lastDraft().shippingMethodId).toBe(2)
  })
})
