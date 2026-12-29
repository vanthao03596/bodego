import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Quote, SavedDraft } from '../features/orders/model'
import type { Draft } from '../features/orders/api'
import { openApp, problem } from './app'
import { button, order, ordersApi, page, quote, shirt } from './orders'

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
      },
    ],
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
  it('is placed with the total that was on screen', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/variants'] = () => page([shirt])
    // The id in the path is made by the page.
    let placed: unknown
    api.fallback = (method, path, body) => {
      if (!path.startsWith('/v1/draft-orders/')) return undefined
      if (method === 'PUT') return quote
      placed = body
      return order
    }

    const { router } = await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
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
    expect(placed).toEqual({ total: 300_000 })
    expect(api.requests.findLast(({ method }) => method === 'PUT')?.body).toMatchObject({
      lines: [{ variantId: 5, quantity: 2, properties: { Note: 'For An' } }],
      address: null,
    })
  })

  const start = async (answer: (draft: Draft) => Quote) => {
    const user = userEvent.setup()
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method, _path, body) => (method === 'PUT' ? answer(body as Draft) : undefined)
    await openApp('/orders/new')
    const add = async () => {
      await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
      await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    }
    await add()
    return { user, add }
  }
  const lastDraft = () => api.requests.findLast(({ method }) => method === 'PUT')?.body as Draft

  it('counts a product that is added again, unless the first has a note', async () => {
    const { user, add } = await start(() => quote)
    await add()
    expect(screen.getByLabelText('Số lượng Shirt, M')).toHaveProperty('value', '2')
    await user.click(await button('Thêm ghi chú cho Shirt, M'))
    expect(document.activeElement).toBe(screen.getByLabelText('Ghi chú cho Shirt, M'))
    await user.keyboard('For An')
    await add()
    expect(screen.getAllByLabelText('Số lượng Shirt, M')).toHaveLength(2)
  })

  it('says which product runs short', async () => {
    const { user } = await start(({ lines }) => ({
      ...quote,
      inStock: lines[0].quantity <= 9,
    }))
    await screen.findByText(/, còn 9$/)
    const quantity = screen.getByLabelText('Số lượng Shirt, M')
    await user.type(quantity, '0')
    const warning = await screen.findByText('Không đủ hàng: chỉ còn 9 tại một địa điểm.')
    expect(quantity.getAttribute('aria-describedby')).toBe(warning.id)
    expect(screen.queryByText(/Không địa điểm nào có đủ/)).toBeNull()
  })

  it('says at once why the API refuses it', async () => {
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method, path) => {
      if (method === 'PUT') api.on[`PUT ${path}`] = () => problem(422, 'Tổng tiền quá lớn.')
      return method === 'PUT' ? quote : undefined
    }
    const user = userEvent.setup()
    await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    await user.type(screen.getByLabelText('Số lượng Shirt, M'), '000')
    expect(await screen.findByText('Tổng tiền quá lớn.')).toBeTruthy()
  })

  it('says when no location has all the products', async () => {
    await start(() => ({ ...quote, inStock: false }))
    expect(await screen.findByText(/Không địa điểm nào có đủ tất cả sản phẩm này/)).toBeTruthy()
  })

  it('starts with the cheapest delivery and follows the products until staff choose', async () => {
    const { user } = await start(({ lines, shippingMethodId }) => {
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
