import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Customer } from '../features/customers/model'
import type { Order } from '../features/orders/model'
import { choose, openApp } from './app'
import { button, order, ordersApi, page, quote, shirt } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

describe('the address of a new order', () => {
  const lastDraft = () => api.requests.findLast(({ method }) => method === 'PUT')?.body
  const start = async (user: ReturnType<typeof userEvent.setup>) => {
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method) => (method === 'PUT' ? quote : undefined)
    await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
  }

  it('starts with a product, with its color in the list', async () => {
    const user = userEvent.setup()
    await start(user)
    await user.click(screen.getByRole('combobox', { name: 'Thêm sản phẩm' }))
    const option = await screen.findByRole('option', { name: /Shirt, M/ })
    expect(option.querySelector('[data-swatch="#1a1a1a"]')).toBeTruthy()
  })

  it("is read from the customer's message", async () => {
    const user = userEvent.setup()
    await start(user)
    await user.click(await button('Dán từ tin nhắn'))
    await user.click(await screen.findByLabelText('Tin nhắn của khách'))
    await user.paste('Nguyễn Thị Lan 0901 234 567\n12 Lê Lợi, P. Sài Gòn, TP.HCM')
    await user.click(await button('Điền địa chỉ'))
    await waitFor(() =>
      expect(lastDraft()).toMatchObject({
        phone: '0901234567',
        address: {
          last_name: 'Nguyễn Thị',
          first_name: 'Lan',
          phone: '0901234567',
          address1: '12 Lê Lợi',
          ward: 'Phường Sài Gòn',
          city: 'Hồ Chí Minh',
          country: 'VN',
        },
      }),
    )
  })

  it('gets its province from the ward', async () => {
    const user = userEvent.setup()
    await start(user)
    await user.type(screen.getByRole('combobox', { name: 'Phường, xã' }), 'ba dinh')
    await user.click(await screen.findByRole('option', { name: 'Phường Ba Đình, Hà Nội' }))
    expect(screen.getByLabelText('Phường, xã')).toHaveProperty('value', 'Phường Ba Đình')
    expect(screen.getByLabelText('Tỉnh, thành phố')).toHaveProperty('value', 'Hà Nội')
  })

  it('spells a known city in full', async () => {
    const user = userEvent.setup()
    await start(user)
    const city = screen.getByRole('combobox', { name: 'Tỉnh, thành phố' })
    await user.type(city, 'tp.hcm')
    await user.tab()
    expect(city).toHaveProperty('value', 'Hồ Chí Minh')
  })

  it('holds nothing back once it is out of sight', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/locations'] = () => page([{ id: 2, name: 'Shop', priority: 1, pickup: true }])
    await start(user)
    const same = screen.getByRole('checkbox', { name: 'Giống địa chỉ giao hàng' })
    await user.click(same)
    await user.type(screen.getAllByLabelText('Số điện thoại nhận hàng')[1], '09')
    await user.click(same)
    await user.type(screen.getByLabelText('Email'), 'a@example.com')
    await waitFor(() =>
      expect(lastDraft()).toMatchObject({ email: 'a@example.com', billingAddress: null }),
    )
    await user.type(screen.getByLabelText('Số điện thoại nhận hàng'), '09')
    await choose(user, screen.getByLabelText('Cách nhận hàng'), 'Khách đến nhận tại Shop')
    await waitFor(() => expect(lastDraft()).toMatchObject({ pickupLocationId: 2, address: null }))
  })
})

describe('an order that a customer has to get', () => {
  const home = {
    first_name: 'Mai',
    last_name: 'Lê',
    phone: '0901234567',
    address1: '1 Lê Lợi',
    ward: '',
    city: 'Huế',
    country: 'VN',
  }
  const mai: Customer = {
    id: 3,
    firstName: 'Mai',
    lastName: 'Lê',
    email: 'mai@example.com',
    phone: '+84901234567',
    language: 'en',
    state: 'guest',
    acceptsMarketing: false,
    createdAt: order.createdAt,
    orderCount: 0,
    spent: 0,
    groupIds: [],
    addresses: [home],
  }
  const patched = () => api.requests.findLast(({ method }) => method === 'PATCH')?.body

  it('needs a street and a city, not just a name', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method) =>
      method === 'PUT'
        ? { ...quote, shippingOptions: [{ methodId: 1, name: 'Express', price: 1 }] }
        : undefined
    await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await user.type(screen.getByLabelText('Email'), 'a@example.com')
    await user.type(screen.getByLabelText('Tên'), 'Mai')
    await screen.findByText('Để đặt hàng, còn cần địa chỉ và tỉnh, thành phố.')
    await user.type(screen.getByLabelText('Địa chỉ'), '1 Lê Lợi')
    await screen.findByText('Để đặt hàng, còn cần tỉnh, thành phố.')
    expect(await button('Đặt hàng')).toHaveProperty('disabled', true)
    await user.type(screen.getByRole('combobox', { name: 'Tỉnh, thành phố' }), 'Huế')
    await waitFor(async () => expect(await button('Đặt hàng')).toHaveProperty('disabled', false))
  })

  it('forgets a customer who was picked by mistake, but not what was typed', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/customers'] = () =>
      page([{ ...mai, name: 'Lê Mai', phone: mai.phone, email: mai.email }])
    api.on['GET /v1/customers/3'] = () => mai
    await openApp('/orders/new')
    const value = (label: string, selector?: string) =>
      screen.getByLabelText<HTMLInputElement>(label, { selector }).value
    const pick = async () => {
      await user.click(await screen.findByRole('combobox', { name: /Khách hàng có sẵn/ }))
      await user.click(await screen.findByRole('option', { name: /Lê Mai/ }))
      await waitFor(() => expect(value('Địa chỉ')).toBe('1 Lê Lợi'))
    }
    const language = () => screen.getByLabelText('Ngôn ngữ của khách').textContent
    await pick()
    expect(value('Email')).toBe('mai@example.com')
    expect(language()).toBe('Tiếng Anh')
    await user.click(await button('Bỏ Lê Mai'))
    expect(language()).toBe('Tiếng Việt')
    expect([value('Email'), value('Số điện thoại', '[name=phone]'), value('Địa chỉ')]).toEqual([
      '',
      '',
      '',
    ])
    expect(value('Tên')).toBe('')

    await pick()
    await user.clear(screen.getByLabelText('Email'))
    await user.type(screen.getByLabelText('Email'), 'other@example.com')
    await user.clear(screen.getByLabelText('Địa chỉ'))
    await user.type(screen.getByLabelText('Địa chỉ'), '2 Lê Lợi')
    await user.click(await button('Bỏ Lê Mai'))
    expect([value('Email'), value('Địa chỉ'), value('Tên')]).toEqual([
      'other@example.com',
      '2 Lê Lợi',
      '',
    ])
  })

  it('keeps what was typed before a customer is picked', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/customers'] = () => page([{ ...mai, name: 'Lê Mai' }])
    api.on['GET /v1/customers/3'] = () => mai
    await openApp('/orders/new')
    const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
    await user.type(await screen.findByLabelText('Email'), 'other@example.com')
    // Someone else gets the parcel, at the usual address.
    await user.type(screen.getByLabelText('Tên'), 'An')
    const pick = async () => {
      await user.click(await screen.findByRole('combobox', { name: /Khách hàng có sẵn/ }))
      await user.click(await screen.findByRole('option', { name: /Lê Mai/ }))
      const phone = screen.getByLabelText('Số điện thoại', { selector: '[name=phone]' })
      await waitFor(() => expect(phone).toHaveProperty('value', '0901234567'))
    }
    await pick()
    expect(value('Email')).toBe('other@example.com')
    expect([value('Họ'), value('Tên'), value('Địa chỉ')]).toEqual(['', 'An', '1 Lê Lợi'])

    await user.click(await button('Bỏ Lê Mai'))
    await user.clear(screen.getByLabelText('Địa chỉ'))
    await user.type(screen.getByLabelText('Địa chỉ'), '9 Hai Bà Trưng')
    await pick()
    expect(value('Địa chỉ')).toBe('9 Hai Bà Trưng')
  })

  it('can have its note changed while a wrong billing address is out of sight', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({ ...order, shippingAddress: home, billingAddress: home })
    api.on['PATCH /v1/orders/1'] = (body) => ({ ...order, ...(body as Partial<Order>) })
    await openApp('/orders/1')
    await user.click(await button('Sửa liên hệ, địa chỉ và ghi chú'))
    const dialog = within(await screen.findByRole('dialog'))
    const other = dialog.getByRole('checkbox', { name: 'Địa chỉ thanh toán khác' })
    await user.click(other)
    await user.type(dialog.getAllByLabelText('Số điện thoại nhận hàng')[1], 'x')
    await user.click(other)
    await user.type(dialog.getByLabelText('Ghi chú'), 'Ring twice')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await screen.findByText('Đã lưu thay đổi.')
    expect(patched()).toEqual({ note: 'Ring twice' })
  })

  it('gets a corrected address checked, and the same one for the bill', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({ ...order, shippingAddress: home, billingAddress: home })
    api.on['PATCH /v1/orders/1'] = (body) => ({ ...order, ...(body as Partial<Order>) })
    await openApp('/orders/1')
    await user.click(await button('Sửa liên hệ, địa chỉ và ghi chú'))
    const dialog = within(await screen.findByRole('dialog'))
    expect(
      dialog
        .getByRole('checkbox', { name: 'Địa chỉ thanh toán khác' })
        .getAttribute('aria-checked'),
    ).toBe('false')
    const phone = dialog.getByLabelText('Số điện thoại nhận hàng')
    await user.clear(dialog.getByLabelText('Địa chỉ'))
    await user.clear(phone)
    await user.type(phone, 'abcxyz')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await dialog.findByText('Nhập số điện thoại, ví dụ 0901 234 567.')
    await user.clear(phone)
    await user.type(phone, '0901 234 568')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await dialog.findByText('Nhập số nhà và tên đường.')
    expect(patched()).toBeUndefined()

    await user.type(dialog.getByLabelText('Địa chỉ'), '2 Lê Lợi')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await screen.findByText('Đã lưu thay đổi.')
    const unused = { address2: '', state: '', postcode: '' }
    const corrected = { ...home, ...unused, address1: '2 Lê Lợi', phone: '0901 234 568' }
    expect(patched()).toEqual({ shippingAddress: corrected, billingAddress: corrected })
  })

  it("can't be archived before it's shipped", async () => {
    const user = userEvent.setup()
    await openApp('/orders/1')
    await user.click(await button('Thao tác khác'))
    await screen.findByRole('menuitem', { name: 'In phiếu giao hàng' })
    expect(screen.queryByRole('menuitem', { name: 'Lưu trữ' })).toBeNull()
  })
})
