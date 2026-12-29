import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { Color } from '../features/colors/api'
import type { Customer } from '../features/customers/model'
import type { PriceList } from '../features/price-lists/model'
import type { Product, VariantRow } from '../features/products/model'
import { choose, openApp, problem, staff, typeDate } from './app'
import { act, bag, button, catalogApi, fill, page, variant, website } from './catalog'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({ resizeImage: async (file: Blob) => file }))

let api: ReturnType<typeof catalogApi>
beforeEach(() => {
  api = catalogApi()
})

const sent = (method: string, path: string) =>
  api.requests.filter((request) => request.method === method && request.path === path)

describe('tracking the stock of a product again', () => {
  it('says that the old number is wrong until someone counts', async () => {
    const user = userEvent.setup()
    const stored = (tracked: boolean) => ({
      ...bag,
      variants: [{ ...variant, tracked, available: 8 }],
    })
    let tracked = true
    api.on['GET /v1/products/1'] = () => stored(tracked)
    api.on['PATCH /v1/products/1'] = () => stored(tracked)
    const save = async (next: boolean) => {
      tracked = next
      await user.click(await button('Lưu thay đổi'))
      await waitFor(() => expect(sent('PATCH', '/v1/products/1')).toHaveLength(next ? 2 : 1))
    }
    await openApp('/products/1')
    const toggle = async () =>
      user.click(await screen.findByRole('checkbox', { name: 'Theo dõi tồn kho' }))
    await screen.findByRole('checkbox', { name: 'Theo dõi tồn kho' })
    expect(screen.queryByText(/chưa trừ hàng đã bán/)).toBeNull()

    await toggle()
    await save(false)
    await screen.findByText('Không theo dõi')
    expect(screen.queryByText(/chưa trừ hàng đã bán/)).toBeNull()

    await toggle()
    await screen.findByText(/Số tồn đang ghi 8, chưa trừ hàng đã bán.*Lưu xong hãy kiểm kho/)
    expect(screen.queryByRole('link', { name: 'Kiểm kho' })).toBeNull()
    await save(true)
    await screen.findByText(/Có thể bán 8, chưa trừ hàng đã bán/)
    expect(screen.getByRole('link', { name: 'Kiểm kho' }).getAttribute('href')).toBe(
      '/inventory/count?q=Bag',
    )
  })
})

describe('several products at once', () => {
  const row = (id: number, title: string) => ({
    id,
    title,
    handle: title.toLowerCase(),
    status: 'draft',
    category: null,
    variantCount: 1,
    minPrice: 100_000,
    maxPrice: 100_000,
    available: null,
    imageId: null,
  })
  const start = async () => {
    const user = userEvent.setup()
    api.on['GET /v1/products'] = () => page([row(1, 'Bag'), row(2, 'Cap'), row(3, 'Tee')])
    api.on['POST /v1/products/batch'] = () => ({ changed: 2 })
    await openApp('/products')
    await user.click(await screen.findByRole('checkbox', { name: /Bag/ }))
    await user.click(screen.getByRole('checkbox', { name: /Tee/ }))
    await screen.findByText('Đã chọn 2 sản phẩm')
    return user
  }
  const changes = () => sent('POST', '/v1/products/batch').map(({ body }) => body)

  it('get another status', async () => {
    const user = await start()
    await user.click(await button('Đổi trạng thái'))
    await user.click(await screen.findByRole('menuitem', { name: 'Đang bán' }))
    await screen.findByText('Đã cập nhật 2 sản phẩm.')
    expect(changes()).toEqual([{ productIds: [1, 3], status: 'active' }])
    expect(screen.queryByText('Đã chọn 2 sản phẩm')).toBeNull()
  })

  it('get another category, or none', async () => {
    const user = await start()
    await user.click(await button('Đổi danh mục'))
    const save = await button('Lưu')
    expect(save).toHaveProperty('disabled', true)
    await choose(
      user,
      within(screen.getByRole('dialog')).getByLabelText('Danh mục'),
      'Không có danh mục',
    )
    await user.click(save)
    await screen.findByText('Đã cập nhật 2 sản phẩm.')
    expect(changes()).toEqual([{ productIds: [1, 3], categoryId: null }])
  })

  it('are taken off a sales channel', async () => {
    const user = await start()
    await user.click(await button('Kênh bán hàng'))
    const dialog = await screen.findByRole('dialog')
    await choose(user, within(dialog).getByLabelText('Kênh'), 'Website')
    await choose(user, within(dialog).getByLabelText('Thay đổi'), 'Ngừng bán trên kênh này')
    await user.click(await button('Lưu'))
    await screen.findByText('Đã cập nhật 2 sản phẩm.')
    expect(changes()).toEqual([{ productIds: [1, 3], removeChannelId: 1 }])
  })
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
    await user.click(await button('Xem ảnh 4'))
    await user.type(await screen.findByLabelText('Mô tả ảnh'), 'Back')
    await user.click(await button('Xong'))
    await act(user, 'ảnh 4, Back', 'Đưa lên trước')
    await act(user, 'ảnh 1, Front', 'Bỏ ảnh')
    await waitFor(() => expect(save).toHaveProperty('disabled', false))
    await user.click(save)
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({
      images: [
        { id: 'bbb', alt: '' },
        { id: 'new-2', alt: 'Back' },
        { id: 'new-1', alt: '' },
      ],
    })
  })

  it('shows an image large, and can make it the main one from there', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await button('Kéo ảnh 2')
    await user.click(await button('Xem ảnh 1, Front'))
    const dialog = await screen.findByRole('dialog', { name: 'Ảnh 1 trên 2, ảnh chính' })
    expect(within(dialog).queryByRole('button', { name: 'Đặt làm ảnh chính' })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Ảnh sau' }))
    await screen.findByRole('dialog', { name: 'Ảnh 2 trên 2' })
    await user.click(await button('Đặt làm ảnh chính'))
    await screen.findByRole('dialog', { name: 'Ảnh 1 trên 2, ảnh chính' })
    await user.click(await button('Xong'))
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({
      images: [
        { id: 'bbb', alt: '' },
        { id: 'aaa', alt: 'Front' },
      ],
    })
  })

  it('puts removed images back where they were', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await act(user, 'ảnh 1, Front', 'Bỏ ảnh')
    await screen.findByText('Đã bỏ ảnh 1, Front.')
    await act(user, 'ảnh 1', 'Bỏ ảnh')
    await screen.findByText('Đã bỏ 2 ảnh.')
    await user.click(await button('Hoàn tác'))
    await user.click(await button('Hoàn tác'))
    await button('Xem ảnh 1, Front')
    await button('Xem ảnh 2')
    expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull()
    expect(await button('Lưu thay đổi')).toHaveProperty('disabled', true)

    await act(user, 'ảnh 1, Front', 'Bỏ ảnh')
    await act(user, 'ảnh 1', 'Bỏ ảnh')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({ images: [] })
  })

  it('keeps a failed upload to try again, and says why saving waits', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    let answer = () => {}
    const upload = api.on['POST /v1/images']
    let attempts = 0
    api.on['POST /v1/images'] = async (...args) => {
      attempts++
      if (attempts === 1) throw new TypeError('Failed to fetch')
      if (attempts === 3) await new Promise<void>((resolve) => (answer = resolve))
      return upload(...args)
    }
    await openApp('/products/1')
    await button('Thêm ảnh')
    await user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, [
      new File(['1'], 'side.png', { type: 'image/png' }),
      new File(['2'], 'back.png', { type: 'image/png' }),
    ])
    await button('Xem ảnh 3')
    // A failed one doesn't hold back saving the others.
    await waitFor(async () =>
      expect(await button('Lưu thay đổi')).toHaveProperty('disabled', false),
    )
    await user.click(await button('Thử lại side.png'))
    await screen.findByText('Đang tải ảnh lên, xong mới lưu được.')
    expect(await button('Lưu thay đổi')).toHaveProperty('disabled', true)
    await waitFor(() => expect(attempts).toBe(3))
    answer()
    await button('Xem ảnh 4')
    expect(screen.queryByText('side.png')).toBeNull()
    expect(await button('Lưu thay đổi')).toHaveProperty('disabled', false)
  })

  it('shows the cost only to those who may see it', async () => {
    await openApp('/products/1')
    await screen.findAllByLabelText(/^Giá vốn/)
    cleanup()
    api.signedIn = staff(8, 'Sam', ['products.view', 'products.edit'])
    await openApp('/products/1')
    await button('Lưu thay đổi')
    expect(screen.queryAllByLabelText(/^Giá vốn/)).toHaveLength(0)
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
    await typeDate(user, 'Bán trên Website từ', '090001012030')
    await user.type(screen.getByLabelText(/^Giá(,|$)/), '100000')
    await user.type(screen.getByLabelText(/^Tồn kho/), '12')
    await user.click(await button('Tạo sản phẩm'))
    await screen.findByText('Đã tạo Bag.')
    expect(sent('POST', '/v1/products')[0].body).toMatchObject({
      categoryId: 6,
      channels: [{ channelId: 1, publishAt: '2030-01-01T02:00:00.000Z' }],
      variants: [{ price: 100_000, initialStock: 12 }],
    })
  })
})

describe('how an option shows', () => {
  const hat: Product = {
    ...bag,
    options: [{ name: 'Màu', display: 'buttons', values: ['Đen', 'Lạ'] }],
    variants: ['Đen', 'Lạ'].map((color, index) => ({
      ...variant,
      id: index + 1,
      sku: `H${index}`,
      price: 100_000 * (index + 1),
      imageId: index === 0 ? null : 'bbb',
      optionValues: [color],
    })),
  }
  const preview = async () => within(await screen.findByRole('region', { name: 'Khách sẽ thấy' }))
  const dots = (inside: HTMLElement) =>
    [...inside.querySelectorAll('[data-swatch]')].map((dot) => dot.getAttribute('data-swatch'))
  let colors: Array<Color>

  beforeEach(() => {
    colors = [{ id: 1, name: 'đen ', hex: '#1a1a1a', hex2: null }]
    api.on['GET /v1/colors'] = () => page(colors)
    api.on['GET /v1/products/1'] = () => hat
    api.on['PATCH /v1/products/1'] = (body) => ({ ...hat, options: (body as Product).options })
  })

  it('changes in the preview, and is saved', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    const shown = await preview()
    await user.click(shown.getByRole('radio', { name: 'Lạ' }))
    expect(shown.getByRole('status').textContent).toMatch(/200\.000/)

    await choose(user, screen.getByLabelText('Kiểu hiển thị'), 'Ô màu')
    // Found by its name, whatever the letters.
    expect(dots(shown.getByRole('radio', { name: 'Đen' }))).toEqual(['#1a1a1a'])
    expect(shown.getByRole('radio', { name: 'Lạ' }).textContent).toBe('Lạ')

    await choose(user, screen.getByLabelText('Kiểu hiển thị'), 'Ô ảnh')
    expect(shown.getByRole('radio', { name: 'Đen' }).textContent).toBe('Đen')
    expect(shown.getByRole('radio', { name: 'Lạ' }).querySelector('img')?.src).toMatch(/bbb$/)

    await choose(user, screen.getByLabelText('Kiểu hiển thị'), 'Danh sách thả xuống')
    expect(shown.getByLabelText('Màu').textContent).toMatch(/Lạ/)

    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({
      options: [{ name: 'Màu', display: 'dropdown', values: ['Đen', 'Lạ'] }],
    })
  })

  it('gets a color for a value that has none, for all products at once', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/colors'] = (body) => {
      const color = { id: 2, ...(body as Omit<Color, 'id'>) }
      colors = [...colors, color]
      return color
    }
    await openApp('/products/1')
    await choose(user, await screen.findByLabelText('Kiểu hiển thị'), 'Ô màu')
    await user.click(await button('Chọn màu cho Lạ'))
    const dialog = within(await screen.findByRole('dialog', { name: 'Màu của Lạ' }))
    const type = async (label: string, hex: string) => {
      const input = dialog.getByLabelText(label)
      await user.clear(input)
      await user.type(input, hex)
      await user.tab()
    }
    await type('Màu: mã màu', '#AA0000')
    await user.click(dialog.getByRole('checkbox', { name: 'Phối hai màu' }))
    await type('Màu thứ hai: mã màu', 'white')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await button('Đổi màu của Lạ')
    expect(sent('POST', '/v1/colors')[0].body).toEqual({
      name: 'Lạ',
      hex: '#aa0000',
      hex2: '#ffffff',
    })
    expect(dots((await preview()).getByRole('radio', { name: 'Lạ' }))).toEqual(['#aa0000#ffffff'])
    // The product isn't saved with it: its own change is still there.
    expect(sent('PATCH', '/v1/products/1')).toEqual([])
    expect(await button('Lưu thay đổi')).toHaveProperty('disabled', false)
  })

  it('has a page with all colors', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/colors/1'] = (body) => ({ ...colors[0], ...(body as Partial<Color>) })
    await openApp('/colors')
    await user.click(await button(/^Sửa/))
    const dialog = within(await screen.findByRole('dialog', { name: 'Sửa màu' }))
    await user.clear(dialog.getByLabelText('Tên'))
    await user.type(dialog.getByLabelText('Tên'), 'Đen tuyền')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await screen.findByText('Đã lưu màu Đen tuyền.')
    expect(sent('PATCH', '/v1/colors/1')[0].body).toEqual({
      name: 'Đen tuyền',
      hex: '#1a1a1a',
      hex2: null,
    })
  })
})

describe('someone who may edit products', () => {
  const sized: Product = {
    ...bag,
    options: [{ name: 'Size', display: 'buttons', values: ['S', 'M'] }],
    variants: ['S', 'M'].map((size, index) => ({
      ...variant,
      id: index + 1,
      sku: size,
      optionValues: [size],
      tracked: true,
      available: 4,
    })),
  }

  it("leaves out a cost that the page didn't get, also once they may see it", async () => {
    const user = userEvent.setup()
    const { unitCost: _, ...hidden } = variant
    api.signedIn = staff(8, 'Kim', ['products.view', 'products.edit'])
    api.on['GET /v1/products/1'] = () => ({ ...bag, variants: [hidden] })
    api.on['PATCH /v1/products/1'] = () => bag
    await openApp('/products/1')
    await user.type(await screen.findByLabelText('Giá'), '0')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    const { variants } = sent('PATCH', '/v1/products/1')[0].body as {
      variants: Array<object>
    }
    expect(variants[0]).toHaveProperty('price')
    expect(variants[0]).not.toHaveProperty('unitCost')
    expect(variants[0]).not.toHaveProperty('costHidden')
  })

  it('hears before saving that they may not delete a variant in stock', async () => {
    const user = userEvent.setup()
    api.signedIn = staff(8, 'Kim', ['products.view', 'products.edit'])
    api.on['GET /v1/products/1'] = () => sized
    await openApp('/products/1')
    await user.click((await screen.findAllByRole('button', { name: 'Bỏ M' }))[0])
    expect(
      await screen.findByText(/đang còn 4 trong kho.*không được xóa biến thể còn hàng/),
    ).toBeTruthy()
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
      language: null,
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
    expect(sent('PATCH', '/v1/customers/1').map(({ body }) => body)).toMatchObject([
      { addresses: [address('2 Lê Lợi'), address('1 Lê Lợi')] },
      { addresses: [address('2 Lê Lợi')] },
    ])
  })
})

describe('saving without a connection', () => {
  it('fails right away, and works once there is one', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/products/1'] = () => bag
    api.on['PATCH /v1/products/1'] = () => ({ ...bag, title: 'Bag 2' })
    await openApp('/products/1')
    await user.type(await screen.findByLabelText('Tên'), ' 2')
    const online = globalThis.fetch
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    window.dispatchEvent(new Event('offline'))
    onTestFinished(() => void window.dispatchEvent(new Event('online')))
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText(/Không kết nối được với máy chủ/)

    vi.stubGlobal('fetch', online)
    window.dispatchEvent(new Event('online'))
    await user.click(await button('Lưu thay đổi'))
    expect(await screen.findByText('Đã lưu Bag 2.')).toBeTruthy()
  })
})

describe('a record that someone else saved meanwhile', () => {
  it('is not overwritten, and can be shown as it is now', async () => {
    const user = userEvent.setup()
    let product: Product = { ...bag, description: '<p>Old</p>' }
    api.on['GET /v1/products/1'] = () => product
    api.on['PATCH /v1/products/1'] = (body) => {
      const { seen } = body as { seen: Partial<Product> }
      return seen.title === product.title
        ? (product = { ...product, title: 'Mine' })
        : problem(409, 'Người khác vừa sửa.', { seen: 'Người khác vừa sửa.' })
    }
    await openApp('/products/1')
    const title = await screen.findByLabelText<HTMLInputElement>('Tên')
    await user.type(title, ' 2')
    product = { ...product, title: 'Theirs' }
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText(/Người khác vừa sửa/)
    expect(sent('PATCH', '/v1/products/1')[0].body).toEqual({
      title: 'Bag 2',
      seen: { title: 'Bag' },
    })
    expect(title.value).toBe('Bag 2')

    // The new version was fetched, but what's typed stays until it's dropped.
    await waitFor(() => expect(sent('GET', '/v1/products/1').length).toBeGreaterThan(1))
    await user.click(await button('Bỏ thay đổi, xem bản mới'))
    await waitFor(() => expect(title.value).toBe('Theirs'))
    await user.type(title, '!')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Mine.')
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
      color: null,
      tracked: false,
      imageId: null,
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

  it('gives only the first price of a variant a quantity', async () => {
    const user = userEvent.setup()
    const found = (id: number, productTitle: string): VariantRow => ({
      id,
      productId: id,
      productTitle,
      title: 'Default Title',
      sku: productTitle,
      price: 100_000,
      color: null,
      tracked: false,
      imageId: null,
      available: 0,
    })
    api.on['GET /v1/variants'] = () => page([found(5, 'Bag'), found(6, 'Cap')])
    api.on['GET /v1/price-lists/4'] = () => ({
      id: 4,
      name: 'Wholesale prices',
      adjustmentBps: 0,
      assignments: [],
      prices: [
        {
          variantId: 5,
          minQty: 1,
          price: 90_000,
          productTitle: 'Bag',
          title: 'Default Title',
          basePrice: 100_000,
        },
      ],
    })
    const add = async (name: RegExp) => {
      await user.click(screen.getByRole('combobox', { name: 'Thêm sản phẩm' }))
      await user.click(await screen.findByRole('option', { name }))
    }
    const texts = (label: string) =>
      screen.queryAllByLabelText<HTMLInputElement>(label).map((input) => input.value)

    await openApp('/price-lists/4')
    const price = await screen.findByLabelText('Giá, Bag')
    await user.clear(price)
    await user.type(price, '80000')
    const quantity = screen.getByLabelText('Từ số lượng, Bag')
    await user.clear(quantity)
    await user.type(quantity, '2')

    await add(/Bag/)
    await add(/Cap/)
    expect(texts('Từ số lượng, Bag')).toEqual(['2', ''])
    expect(texts('Giá, Bag')).toEqual(['80.000', ''])
    expect(texts('Từ số lượng, Cap')).toEqual(['1'])

    // Once its prices are gone, the next one is the first again.
    await user.click(screen.getAllByRole('button', { name: 'Bỏ Bag' })[0])
    await user.click(screen.getByRole('button', { name: 'Bỏ Bag' }))
    await add(/Bag/)
    expect(texts('Từ số lượng, Bag')).toEqual(['1'])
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
