import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { Channel } from '../features/channels/api'
import type { Color } from '../features/colors/api'
import type { Customer } from '../features/customers/model'
import type { PriceList } from '../features/price-lists/model'
import type { Product, VariantRow } from '../features/products/model'
import { choose, fakeApi, openApp, problem, staff, typeDate } from './app'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({ resizeImage: async (file: Blob) => file }))

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

const website: Channel = { id: 1, name: 'Website', productCount: 0 }
const variant = {
  id: 5,
  title: 'Default Title',
  imageId: null,
  optionValues: [],
  price: 100_000,
  compareAtPrice: null,
  sku: 'BAG',
  unitCost: null,
  weightG: 0,
  tracked: false,
  requiresShipping: true,
  taxable: true,
  oversell: false,
  inventoryItemId: 9,
  available: 0,
}
const bag: Product = {
  id: 1,
  title: 'Bag',
  handle: 'bag',
  status: 'active',
  description: '<p>Made of <strong>canvas</strong>.</p>',
  images: [
    { id: 'aaa', alt: 'Front' },
    { id: 'bbb', alt: '' },
  ],
  attributes: {},
  options: [],
  variants: [variant],
  categoryId: null,
  channels: [],
}

const button = (name: string | RegExp) => screen.findByRole('button', { name })

/** Chooses from the menu of an image. */
const act = async (user: UserEvent, image: string, action: string) => {
  await user.click(await button(`Thao tác với ${image}`))
  await user.click(await screen.findByRole('menuitem', { name: action }))
}

let api: ReturnType<typeof fakeApi>
const sent = (method: string, path: string) =>
  api.requests.filter((request) => request.method === method && request.path === path)

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/channels'] = () => page([website])
  api.on['GET /v1/categories'] = () => page([{ id: 6, name: 'Bags', productCount: 1 }])
  api.on['GET /v1/customer-groups'] = () =>
    page([{ id: 3, name: 'Wholesale', minOrders: null, memberCount: 0 }])
})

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

  it('has a name for every control, for people and agents', async () => {
    const agent = createAgent()
    await openApp('/products/1')
    await button('Xem ảnh 1, Front')
    const labels = agent.snapshot().map(({ label }) => label)
    for (const label of ['Xem ảnh 1, Front', 'Thao tác với ảnh 2', 'Kéo ảnh 2'])
      expect(labels).toContain(label)
    const result = await agent.act({
      steps: [{ ref: 'Xem ảnh 2', action: 'press', args: [] }],
    })
    expect(result.ok).toBe(true)
    await screen.findByRole('dialog', { name: 'Ảnh 2 trên 2' })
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

  it('can remove the last image', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await act(user, 'ảnh 1, Front', 'Bỏ ảnh')
    await act(user, 'ảnh 1', 'Bỏ ảnh')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({ images: [] })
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
      channels: [{ channelId: 1, publishAt: new Date('2030-01-01T09:00').toISOString() }],
      variants: [{ price: 100_000, initialStock: 12 }],
    })
  })
})

/** Clicks the cell and types, as in a spreadsheet. */
const fill = async (user: UserEvent, sheet: HTMLElement, cell: number, text: string) => {
  await user.click(within(sheet).getAllByRole('gridcell')[cell])
  await user.keyboard(`${text}{Enter}`)
}

describe('the variants of a product', () => {
  const [first] = bag.variants
  const names = ['Red / S', 'Red / M', 'Blue / S', 'Blue / M']
  const shirt: Product = {
    ...bag,
    options: [
      { name: 'Color', display: 'buttons', values: ['Red', 'Blue'] },
      { name: 'Size', display: 'buttons', values: ['S', 'M'] },
    ],
    variants: names.map((name, index) => ({
      ...first,
      id: index + 1,
      sku: `T${index + 1}`,
      optionValues: name.split(' / '),
      weightG: 100 + index,
      tracked: true,
      available: 10,
    })),
  }
  const saved = async (user: UserEvent) => {
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    return sent('PATCH', '/v1/products/1')[0].body
  }
  beforeEach(() => {
    api.on['GET /v1/products/1'] = () => shirt
    api.on['PATCH /v1/products/1'] = () => shirt
  })

  it('change together, and keep what they differ in', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn nhóm Blue' }))
    await user.click(await button('Sửa mục đã chọn'))
    const dialog = await screen.findByRole('dialog', { name: 'Sửa 2 biến thể' })
    const apply = within(dialog).getByRole('button', { name: 'Áp dụng' })
    expect(apply).toHaveProperty('disabled', true)
    const price = within(dialog).getByLabelText('Giá')
    await user.clear(price)
    await user.type(price, 'x')
    expect(price).toHaveProperty('value', '')
    expect(apply).toHaveProperty('disabled', true)
    await user.type(price, '250.000')
    expect(within(dialog).getByLabelText('Cân nặng (g)')).toHaveProperty(
      'placeholder',
      'Nhiều giá trị',
    )
    await user.click(within(dialog).getByRole('checkbox', { name: 'Bán khi hết hàng' }))
    await user.click(apply)
    expect(await saved(user)).toMatchObject({
      variants: [
        { price: first.price, oversell: false },
        { price: first.price, oversell: false },
        { price: 250_000, weightG: 102, oversell: true },
        { price: 250_000, weightG: 103, oversell: true },
      ],
    })
  })

  it('get one price per group, whichever option groups them', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await choose(user, await screen.findByLabelText('Gom theo'), 'Size')
    await user.clear(screen.getByLabelText('Giá cả nhóm M'))
    await user.type(screen.getByLabelText('Giá cả nhóm M'), '300000{Enter}')
    expect(await saved(user)).toMatchObject({
      variants: [
        { price: first.price },
        { price: 300_000 },
        { price: first.price },
        { price: 300_000 },
      ],
    })
  })

  it('come back as they were after they were removed', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.click(await button('Bỏ Red / S'))
    await user.click(await button('Bỏ Blue / M'))
    expect(screen.getByText(/Khi lưu sẽ xóa 2 biến thể, đang còn 20 trong kho/)).toBeTruthy()
    await user.click(await button('Thêm lại'))
    await user.click(await screen.findByRole('menuitem', { name: 'Red / S' }))
    expect(await saved(user)).toMatchObject({
      variants: [
        { id: 1, sku: 'T1' },
        { id: 2, sku: 'T2' },
        { id: 3, sku: 'T3' },
      ],
    })
  })

  it('follow the order of the options and their values, set with the keyboard', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    ;(await button('Kéo Blue')).focus()
    await user.keyboard(' {ArrowLeft} ')
    ;(await button('Kéo phân loại Size')).focus()
    await user.keyboard(' {ArrowUp} ')
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Kéo phân loại Size'),
    )
    expect(await saved(user)).toMatchObject({
      options: [
        { name: 'Size', display: 'buttons', values: ['S', 'M'] },
        { name: 'Color', values: ['Blue', 'Red'] },
      ],
      variants: [
        { id: 3, optionValues: ['S', 'Blue'] },
        { id: 1, optionValues: ['S', 'Red'] },
        { id: 4, optionValues: ['M', 'Blue'] },
        { id: 2, optionValues: ['M', 'Red'] },
      ],
    })
  })

  it('get an image together, and lose it with the image', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.click(await button('Ảnh nhóm Blue'))
    const dialog = await screen.findByRole('dialog', { name: 'Ảnh cho 2 biến thể' })
    await user.click(within(dialog).getByRole('button', { name: 'Front' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(await button('Ảnh Red / S'))
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Ảnh của Red / S' })).getByRole('button', {
        name: 'Ảnh 2',
      }),
    )
    await act(user, 'ảnh 2', 'Bỏ ảnh')
    await screen.findByText(/^Đã bỏ ảnh 2. 1 biến thể đang dùng ảnh vừa bỏ/)
    expect(await saved(user)).toMatchObject({
      images: [{ id: 'aaa' }],
      variants: [
        { id: 1, imageId: null },
        { id: 2, imageId: null },
        { id: 3, imageId: 'aaa' },
        { id: 4, imageId: 'aaa' },
      ],
    })
  })

  it('can use an image that is uploaded for them', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    api.on['POST /v1/images'] = () => ({ id: 'new' })
    await openApp('/products/1')
    await user.click(await button('Ảnh Red / M'))
    const dialog = await screen.findByRole('dialog', { name: 'Ảnh của Red / M' })
    await user.upload(
      dialog.querySelector<HTMLInputElement>('input[type=file]')!,
      new File(['1'], 'm.png', { type: 'image/png' }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await saved(user)).toMatchObject({
      images: [{ id: 'aaa' }, { id: 'bbb' }, { id: 'new', alt: '' }],
      variants: [{ imageId: null }, { imageId: 'new' }, { imageId: null }, { imageId: null }],
    })
  })

  it('are only merged after asking', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.click(await button('Bỏ phân loại Size'))
    await user.click(await button('Hủy'))
    expect(screen.getByLabelText('Giá, Red / S')).toBeTruthy()
    await user.click(await button('Bỏ phân loại Size'))
    await user.click(await button('Bỏ và gộp'))
    expect(await saved(user)).toMatchObject({
      options: [{ name: 'Color' }],
      variants: [
        { id: 1, optionValues: ['Red'] },
        { id: 3, optionValues: ['Blue'] },
      ],
    })
  })

  it('show again in a closed group when they have to be corrected', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.clear(await screen.findByLabelText('Giá, Blue / S'))
    await user.click(await button('Blue 2'))
    expect(screen.queryByLabelText('Giá, Blue / S')).toBeNull()
    await user.click(await button('Lưu thay đổi'))
    expect((await screen.findByLabelText('Giá, Blue / S')).getAttribute('aria-invalid')).toBe(
      'true',
    )
    expect(sent('PATCH', '/v1/products/1')).toEqual([])
  })

  /** The boxes with an error, with its text. */
  const wrong = () =>
    [...document.querySelectorAll('.stacked-table [aria-invalid=true]')].map((box) =>
      [box.getAttribute('aria-label'), box.closest('td')?.querySelector('p')?.textContent].join(
        ': ',
      ),
    )

  it('show each error in its own box, until that box is right', async () => {
    const user = userEvent.setup()
    const long = 'SKU, Red / M: Nhập tối đa 64 ký tự.'
    await openApp('/products/1')
    const price = await screen.findByLabelText('Giá, Red / M')
    const sku = screen.getByLabelText('SKU, Red / M')
    await user.clear(price)
    await user.clear(sku)
    await user.click(sku)
    await user.paste('x'.repeat(65))
    await user.clear(screen.getByLabelText('Giá, Blue / S'))
    await user.click(await button('Lưu thay đổi'))
    await waitFor(() =>
      expect(wrong()).toEqual([
        'Giá, Red / M: Nhập số tiền.',
        long,
        'Giá, Blue / S: Nhập số tiền.',
      ]),
    )

    // Of the two in one row, only the one that is right goes, and it can come back.
    await user.type(price, '5')
    await waitFor(() => expect(wrong()).toEqual([long, 'Giá, Blue / S: Nhập số tiền.']))
    await user.clear(price)
    await waitFor(() => expect(wrong()).toHaveLength(3))
    await user.type(price, '200000')
    await user.type(sku, '{Backspace}')
    await waitFor(() => expect(wrong()).toEqual(['Giá, Blue / S: Nhập số tiền.']))

    // The row above goes, and the error stays with its variant.
    await user.click(await button('Bỏ Red / M'))
    await waitFor(() => expect(wrong()).toEqual(['Giá, Blue / S: Nhập số tiền.']))
    await user.type(screen.getByLabelText('Giá, Blue / S'), '300000')
    await waitFor(() => expect(wrong()).toEqual([]))
    expect(await saved(user)).toMatchObject({
      variants: [
        { id: 1, price: first.price },
        { id: 3, price: 300_000 },
        { id: 4, price: first.price },
      ],
    })
  })

  it('keep every edit when typing, ticking and bulk changes take turns', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    const type = async (label: string, text: string) => {
      await user.clear(await screen.findByLabelText(label))
      await user.type(screen.getByLabelText(label), text)
    }
    const tick = async (name: string) =>
      user.click(await screen.findByRole('checkbox', { name: `Chọn ${name}` }))
    await type('Giá, Red / S', '110000')
    await type('SKU, Blue / M', 'NEW')
    await tick('Red / S')
    await tick('Blue / M')
    await tick('Blue / S')
    await tick('Blue / S')
    await screen.findByText('Đã chọn 2 biến thể')
    await type('Giá, Red / S', '120000')
    await type('Giá so sánh, Blue / S', '130000')
    await user.click(await button('Sửa mục đã chọn'))
    const dialog = await screen.findByRole('dialog', { name: 'Sửa 2 biến thể' })
    await user.type(within(dialog).getByLabelText('Cân nặng (g)'), '700')
    await user.click(within(dialog).getByRole('button', { name: 'Áp dụng' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await type('SKU, Red / S', 'LAST')
    const [one, two, three, four] = shirt.variants.map((stored) => {
      const { title: _title, inventoryItemId: _item, available: _available, ...kept } = stored
      return { ...kept, initialStock: 0 }
    })
    // The whole request: nothing else may change.
    expect(await saved(user)).toEqual({
      options: shirt.options,
      variants: [
        { ...one, price: 120_000, sku: 'LAST', weightG: 700 },
        two,
        { ...three, compareAtPrice: 130_000 },
        { ...four, sku: 'NEW', weightG: 700 },
      ],
      seen: expect.anything(),
    })
  })

  it('have buttons for their own row after the rows moved, were renamed and added', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.type(await screen.findByLabelText('SKU, Red / M'), '-x')
    await user.click(screen.getByRole('checkbox', { name: 'Chọn Red / M' }))
    ;(await button('Kéo Blue')).focus()
    await user.keyboard(' {ArrowLeft} ')
    const value = await screen.findByLabelText('Giá trị Blue')
    await user.clear(value)
    await user.type(value, 'Green{Enter}')
    await user.type(screen.getByLabelText('Giá trị mới cho Size'), 'L{Enter}')
    await user.type(await screen.findByLabelText('SKU, Green / L'), 'GL')
    // Ticked before the others came: still the same one.
    expect(
      screen
        .getAllByRole('checkbox', { checked: true })
        .map((box) => box.getAttribute('aria-label')),
    ).toContain('Chọn Red / M')
    await screen.findByText('Đã chọn 1 biến thể')

    await user.click(await button('Chi tiết Red / M'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Cân nặng (g)')).toHaveProperty('value', '101')
    await user.clear(within(dialog).getByLabelText('Cân nặng (g)'))
    await user.type(within(dialog).getByLabelText('Cân nặng (g)'), '555')
    await user.click(within(dialog).getByRole('button', { name: 'Áp dụng' }))
    await screen.findByText('555 g')
    await user.click(await button('Ảnh Green / M'))
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Ảnh của Green / M' })).getByRole('button', {
        name: 'Front',
      }),
    )
    await user.click(await button('Bỏ Green / S'))
    expect(await saved(user)).toMatchObject({
      variants: [
        { id: 4, optionValues: ['Green', 'M'], imageId: 'aaa', weightG: 103 },
        { id: 0, optionValues: ['Green', 'L'], imageId: null, sku: 'GL' },
        { id: 1, optionValues: ['Red', 'S'], imageId: null, weightG: 100 },
        { id: 2, optionValues: ['Red', 'M'], imageId: null, weightG: 555, sku: 'T2-x' },
        { id: 0, optionValues: ['Red', 'L'], imageId: null },
      ],
    })
  })

  it('show what was saved, and can be edited, dropped and saved again', async () => {
    const user = userEvent.setup()
    let stored = shirt
    let outdated = false
    api.on['GET /v1/products/1'] = () => stored
    api.on['PATCH /v1/products/1'] = (body) => {
      if (outdated) return problem(409, 'Người khác vừa sửa.', { seen: 'Người khác vừa sửa.' })
      const { variants } = body as Product
      // The API tidies the SKU, and something was sold meanwhile.
      stored = {
        ...shirt,
        variants: shirt.variants.map((before, index) => ({
          ...before,
          price: variants[index].price,
          sku: variants[index].sku.toUpperCase(),
          available: 7,
        })),
      }
      return stored
    }
    await openApp('/products/1')
    const sku = () => screen.getByLabelText<HTMLInputElement>('SKU, Blue / S')
    await screen.findByLabelText('SKU, Blue / S')
    await user.clear(sku())
    await user.type(sku(), 'one')
    await user.click(await button('Lưu thay đổi'))
    await waitFor(() => expect(sku().value).toBe('ONE'))
    expect(screen.getAllByRole('link', { name: '7' })).toHaveLength(4)

    // Leaving asks first, as long as something isn't saved.
    await user.type(sku(), '-two')
    await user.click(screen.getByRole('link', { name: 'Tất cả sản phẩm' }))
    await user.click(await button('Sửa tiếp'))
    expect(sku().value).toBe('ONE-two')
    // Someone else was first: their version, with nothing left of the edits.
    outdated = true
    await user.click(await button('Lưu thay đổi'))
    await user.click(await button('Bỏ thay đổi, xem bản mới'))
    await waitFor(() => expect(sku().value).toBe('ONE'))
    outdated = false

    await user.type(sku(), '-three')
    await user.click(await button('Lưu thay đổi'))
    await waitFor(() => expect(sku().value).toBe('ONE-THREE'))
    expect(sent('PATCH', '/v1/products/1')[2].body).toMatchObject({
      variants: [{ sku: 'T1' }, { sku: 'T2' }, { sku: 'ONE-three' }, { sku: 'T4' }],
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

describe('the sheet of a form', () => {
  it('fills in the variants of a product', async () => {
    const user = userEvent.setup()
    const [first] = bag.variants
    const variants = ['S', 'M'].map((size, index) => ({
      ...first,
      id: index + 1,
      sku: size,
      optionValues: [size],
    }))
    const sized = {
      ...bag,
      options: [{ name: 'Size', display: 'buttons', values: ['S', 'M'] }],
      variants,
    }
    api.on['GET /v1/products/1'] = () => sized
    api.on['PATCH /v1/products/1'] = () => sized
    await openApp('/products/1')
    await user.click(await button('Nhập nhanh'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhập nhanh biến thể' })
    await fill(user, dialog, 7, 'x')
    const apply = within(dialog).getByRole('button', { name: 'Áp dụng' })
    expect(apply).toHaveProperty('disabled', true)
    // Escape would lose what was filled in.
    await user.keyboard('{Escape}')
    await fill(user, dialog, 7, '250000.00')
    await user.click(apply)
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('Đã lưu Bag.')
    expect(sent('PATCH', '/v1/products/1')[0].body).toMatchObject({
      variants: [{ price: first.price }, { price: 250_000 }],
    })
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
