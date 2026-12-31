import { act as settle, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Product } from '../features/products/model'
import { button, choose, openApp, problem } from './app'
import { act, bag, catalogApi, fill, sized, variant } from './catalog'
import { stored } from './media'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({ resizeImage: async (file: Blob) => file }))

let api: ReturnType<typeof catalogApi>
beforeEach(() => {
  api = catalogApi()
})

describe('the variants of a product', () => {
  const names = ['Red / S', 'Red / M', 'Blue / S', 'Blue / M']
  const shirt: Product = {
    ...bag,
    options: [
      { name: 'Color', display: 'buttons', values: ['Red', 'Blue'] },
      { name: 'Size', display: 'buttons', values: ['S', 'M'] },
    ],
    variants: names.map((name, index) => ({
      ...variant,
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
    return api.sent('PATCH', '/v1/products/1')[0]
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
        { price: variant.price, oversell: false },
        { price: variant.price, oversell: false },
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
        { price: variant.price },
        { price: 300_000 },
        { price: variant.price },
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

  it('get images together, and lose one with the image', async () => {
    const user = userEvent.setup()
    await openApp('/products/1')
    await user.click(await button('Ảnh nhóm Blue'))
    const dialog = await screen.findByRole('dialog', { name: 'Ảnh cho 2 biến thể' })
    const press = (inside: HTMLElement, name: string) =>
      user.click(within(inside).getByRole('button', { name }))
    // In the order of the presses, and a second press takes one out again.
    for (const name of ['Front', 'Ảnh 2', 'Front', 'Front']) await press(dialog, name)
    const place = (name: string) =>
      within(dialog).getByRole('button', { name }).getAttribute('aria-description')
    expect([place('Ảnh 2'), place('Front')]).toEqual([
      'Ảnh thứ 1 của biến thể',
      'Ảnh thứ 2 của biến thể',
    ])
    await press(dialog, 'Xong')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await button('Ảnh nhóm Blue, 2 ảnh')
    await user.click(await button('Ảnh Red / S'))
    const other = await screen.findByRole('dialog', { name: 'Ảnh của Red / S' })
    await press(other, 'Ảnh 2')
    await press(other, 'Xong')
    // The others have another image left.
    await act(user, 'ảnh 2', 'Bỏ ảnh')
    await screen.findByText(/^Đã bỏ ảnh 2. 1 biến thể đang dùng ảnh vừa bỏ/)
    expect(await saved(user)).toMatchObject({
      images: [{ id: 'aaa' }],
      variants: [
        { id: 1, imageIds: [] },
        { id: 2, imageIds: [] },
        { id: 3, imageIds: ['aaa'] },
        { id: 4, imageIds: ['aaa'] },
      ],
    })
  })

  it('can use images that are uploaded for them', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    let uploaded = 0
    api.on['POST /v1/images'] = () => stored(`new${++uploaded}`)
    await openApp('/products/1')
    await user.click(await button('Ảnh Red / M'))
    const dialog = await screen.findByRole('dialog', { name: 'Ảnh của Red / M' })
    await user.upload(
      dialog.querySelector<HTMLInputElement>('input[type=file]')!,
      ['front.png', 'back.png'].map((name) => new File(['1'], name, { type: 'image/png' })),
    )
    await within(dialog).findByRole('button', { name: 'Ảnh 4', pressed: true })
    await user.click(within(dialog).getByRole('button', { name: 'Xong' }))
    expect(await saved(user)).toMatchObject({
      images: [{ id: 'aaa' }, { id: 'bbb' }, { id: 'new1', alt: '' }, { id: 'new2', alt: '' }],
      variants: [
        { imageIds: [] },
        { imageIds: ['new1', 'new2'] },
        { imageIds: [] },
        { imageIds: [] },
      ],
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
    expect(api.sent('PATCH', '/v1/products/1')).toEqual([])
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
        { id: 1, price: variant.price },
        { id: 3, price: 300_000 },
        { id: 4, price: variant.price },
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
      const { inventoryItemId: _item, available: _available, ...kept } = stored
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
    await user.click(await button('Xong'))
    await user.click(await button('Bỏ Green / S'))
    expect(await saved(user)).toMatchObject({
      variants: [
        { id: 4, optionValues: ['Green', 'M'], imageIds: ['aaa'], weightG: 103 },
        { id: 0, optionValues: ['Green', 'L'], imageIds: [], sku: 'GL' },
        { id: 1, optionValues: ['Red', 'S'], imageIds: [], weightG: 100 },
        { id: 2, optionValues: ['Red', 'M'], imageIds: [], weightG: 555, sku: 'T2-x' },
        { id: 0, optionValues: ['Red', 'L'], imageIds: [] },
      ],
    })
  })

  it('stay the ones of an open dialog while someone else removes others', async () => {
    const user = userEvent.setup()
    let stored = shirt
    api.on['GET /v1/products/1'] = () => stored
    const { queryClient } = await openApp('/products/1')
    await user.click(await button('Chi tiết Blue / S'))
    await screen.findByRole('dialog', { name: 'Biến thể Blue / S' })
    const without = (gone: number) => {
      stored = { ...stored, variants: stored.variants.filter(({ id }) => id !== gone) }
      return settle(() => queryClient.invalidateQueries())
    }
    await without(1)
    await waitFor(() => expect(screen.queryByLabelText('SKU, Red / S')).toBeNull())
    await screen.findByRole('dialog', { name: 'Biến thể Blue / S' })
    await without(3)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByLabelText('SKU, Blue / M')).toBeTruthy()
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
    expect(api.sent('PATCH', '/v1/products/1')[2]).toMatchObject({
      variants: [{ sku: 'T1' }, { sku: 'T2' }, { sku: 'ONE-three' }, { sku: 'T4' }],
    })
  })
})

describe('the sheet of a form', () => {
  it('fills in the variants of a product', async () => {
    const user = userEvent.setup()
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
    expect(api.sent('PATCH', '/v1/products/1')[0]).toMatchObject({
      variants: [{ price: variant.price }, { price: 250_000 }],
    })
  })
})
