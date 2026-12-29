import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, expect, it } from 'vitest'

import type { Category } from '../features/categories/api'
import type { Spec } from '../features/specs/api'
import { fakeApi, openApp, staff } from './app'

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

const spec = (id: number, name: string, type: Spec['type'], values: Array<string> = []): Spec => ({
  id,
  name,
  type,
  unit: type === 'number' ? 'cm' : null,
  filter: false,
  values: values.map((value, index) => ({ id: id * 10 + index, name: value })),
  productCount: 0,
})
const mark = (id: number, ...marks: Array<'needed' | 'highlight'>) => ({
  id,
  needed: marks.includes('needed'),
  highlight: marks.includes('highlight'),
})

let api: ReturnType<typeof fakeApi>
let specs: Array<Spec>
const shirts: Category = {
  id: 6,
  name: 'Áo',
  productCount: 1,
  groups: [
    { name: 'Kiểu dáng', specs: [mark(1, 'needed', 'highlight'), mark(2)] },
    { name: 'Nhãn', specs: [mark(3, 'needed')] },
  ],
}
const bags: Category = { id: 7, name: 'Túi', productCount: 0, groups: [] }
const sent = (method: string, path: string) =>
  api.requests
    .filter((request) => request.method === method && request.path === path)
    .map(({ body }) => body)

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  specs = [
    spec(1, 'Chất liệu', 'choices', ['Cotton', 'Linen']),
    spec(2, 'Kiểu cổ', 'choice', ['Cổ tròn', 'Cổ tim']),
    spec(3, 'Thành phần', 'text'),
    spec(4, 'Dài áo', 'number'),
  ]
  api.on['GET /v1/specs'] = () => page(specs)
  api.on['GET /v1/categories'] = () => page([shirts, bags])
  api.on['GET /v1/categories/7'] = () => bags
})

const product = {
  id: 1,
  title: 'Tee',
  handle: 'tee',
  status: 'active',
  description: '',
  images: [],
  specs: [
    {
      id: 1,
      name: 'Chất liệu',
      values: [{ id: 10, name: 'Cotton' }],
      text: null,
      number: null,
      yes: null,
    },
    { id: 4, name: 'Dài áo', values: [], text: null, number: 70.5, yes: null },
  ],
  attributes: { 'Số cúc': '4' },
  options: [],
  variants: [
    {
      id: 5,
      title: 'Default Title',
      imageId: null,
      optionValues: [],
      price: 100_000,
      compareAtPrice: null,
      sku: '',
      unitCost: null,
      weightG: 0,
      tracked: false,
      requiresShipping: true,
      taxable: true,
      oversell: false,
      inventoryItemId: 9,
      available: 0,
    },
  ],
  categoryId: 6,
  channels: [],
}

it('fills in the specs of a product, and only sends those', async () => {
  const user = userEvent.setup()
  api.on['GET /v1/products/1'] = () => product
  api.on['PATCH /v1/products/1'] = () => product
  // A value that's missing is made at once, without a dialog.
  api.on['POST /v1/specs/2/values'] = (body) => {
    const { name } = body as { name: string }
    specs = specs.map((one) =>
      one.id === 2 ? { ...one, values: [...one.values, { id: 29, name }] } : one,
    )
    return specs[1]
  }
  await openApp('/products/1')

  const shape = await screen.findByRole('group', { name: 'Kiểu dáng' })
  // It isn't in the template, but the product has it.
  const others = screen.getByRole('group', { name: 'Thông số khác' })
  expect(within(others).getByLabelText('Dài áo (cm)')).toHaveProperty('value', '70,5')
  expect(screen.getByLabelText('Tên', { selector: '[name="attributes.0.name"]' })).toHaveProperty(
    'value',
    'Số cúc',
  )
  expect(screen.getByText(/^Còn 1 ô cần điền: Thành phần\. Bạn vẫn lưu được/)).toBeTruthy()

  const fabric = within(shape).getByRole('combobox', { name: 'Chất liệu' })
  await user.click(fabric)
  await user.click(await screen.findByRole('option', { name: 'Linen' }))
  await user.keyboard('{Escape}')
  const collar = within(shape).getByRole('combobox', { name: 'Kiểu cổ' })
  await user.click(collar)
  await user.keyboard('Cổ bẻ')
  await user.click(await screen.findByRole('option', { name: 'Tạo giá trị “Cổ bẻ”' }))
  await waitFor(() => expect(collar).toHaveProperty('value', 'Cổ bẻ'))
  await user.type(screen.getByLabelText('Thành phần'), '55% linen')
  expect(screen.queryByText(/ô cần điền/)).toBeNull()
  await user.click(within(others).getByRole('button', { name: 'Bỏ Dài áo' }))
  expect(screen.queryByRole('group', { name: 'Thông số khác' })).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
  await waitFor(() => expect(sent('PATCH', '/v1/products/1')).toHaveLength(1))
  expect(sent('PATCH', '/v1/products/1')).toEqual([
    {
      specs: [
        { id: 1, valueIds: [10, 11], text: '' },
        { id: 2, valueIds: [29], text: '' },
        { id: 3, valueIds: [], text: '55% linen' },
      ],
      seen: { specs: product.specs },
    },
  ])
})

it('starts the template of a category from a ready one', async () => {
  const user = userEvent.setup()
  api.on['PATCH /v1/categories/7'] = (body) => ({ ...bags, ...(body as Partial<Category>) })
  await openApp('/categories/7')
  await user.click(await screen.findByRole('button', { name: 'Lấy từ mẫu có sẵn' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Chép từ danh mục Áo' }))

  // What the shop doesn't have, or the template has already, isn't added.
  await user.click(screen.getByRole('button', { name: 'Lấy từ mẫu có sẵn' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Mẫu Áo' }))
  expect(screen.getAllByLabelText('Tên nhóm')).toHaveLength(2)

  const composition = screen.getByRole('group', { name: 'Thành phần' })
  await user.click(within(composition).getByRole('checkbox', { name: 'Nổi bật' }))
  await user.click(screen.getByRole('button', { name: 'Bỏ Kiểu cổ' }))
  const [first] = screen.getAllByLabelText('Tên nhóm')
  await user.clear(first)
  await user.type(first, 'Nhãn')
  await user.click(screen.getByRole('button', { name: 'Lưu mẫu' }))
  await screen.findByText('Đã có nhóm tên này.')
  expect(sent('PATCH', '/v1/categories/7')).toEqual([])

  await user.clear(first)
  await user.type(first, 'Vải')
  await user.click(screen.getByRole('button', { name: 'Lưu mẫu' }))
  await screen.findByText('Đã lưu mẫu thông số của Túi.')
  expect(sent('PATCH', '/v1/categories/7')).toEqual([
    {
      groups: [
        { name: 'Vải', specs: [mark(1, 'needed', 'highlight')] },
        { name: 'Nhãn', specs: [mark(3, 'needed', 'highlight')] },
      ],
      seen: { groups: [] },
    },
  ])
})

it('keeps a value that was typed but not entered, and the commas in it', async () => {
  const user = userEvent.setup()
  api.on['PATCH /v1/specs/2'] = () => specs[1]
  await openApp('/specs')
  await user.click(await screen.findByRole('button', { name: 'Sửa Kiểu cổ' }))
  const dialog = await screen.findByRole('dialog', { name: 'Sửa thông số' })
  await user.click(within(dialog).getByRole('button', { name: 'Bỏ Cổ tim' }))
  await user.type(within(dialog).getByLabelText('Giá trị mới'), 'Cổ bẻ, có cúc')
  await user.click(within(dialog).getByRole('checkbox', { name: /^Khách lọc được/ }))
  await user.click(within(dialog).getByRole('button', { name: 'Lưu' }))
  await waitFor(() => expect(sent('PATCH', '/v1/specs/2')).toHaveLength(1))
  expect(sent('PATCH', '/v1/specs/2')[0]).toMatchObject({
    name: 'Kiểu cổ',
    type: 'choice',
    unit: null,
    filter: true,
    values: [
      { id: 20, name: 'Cổ tròn' },
      { id: 0, name: 'Cổ bẻ, có cúc' },
    ],
  })
})

it('keeps what is filled in while a new value is being made', async () => {
  const user = userEvent.setup()
  api.on['GET /v1/products/1'] = () => ({ ...product, specs: [] })
  let answer = () => {}
  api.on['POST /v1/specs/2/values'] = () =>
    new Promise((resolve) => {
      answer = () => {
        specs[1] = spec(2, 'Kiểu cổ', 'choice', ['Cổ tròn', 'Cổ tim', 'Cổ bẻ'])
        resolve(specs[1])
      }
    })
  await openApp('/products/1')
  const collar = await screen.findByRole('combobox', { name: 'Kiểu cổ' })
  await user.click(collar)
  await user.keyboard('Cổ bẻ')
  await user.click(await screen.findByRole('option', { name: 'Tạo giá trị “Cổ bẻ”' }))
  const text = screen.getByLabelText('Thành phần')
  await user.type(text, '55% linen')
  answer()
  await waitFor(() => expect(collar).toHaveProperty('value', 'Cổ bẻ'))
  expect(text).toHaveProperty('value', '55% linen')
})

it('says who can make the file of the specs', async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  api.signedIn = staff(7, 'Grace', ['products.view', 'products.edit'])
  api.on['GET /v1/products'] = () => page([])
  await openApp('/products')
  await user.click(await screen.findByRole('button', { name: 'Nhập từ Excel' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Thông số của sản phẩm' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Nhập thông số từ Excel' }))
  dialog.getByText(/^Vai trò của bạn không được xuất file\./)
  expect(dialog.queryByRole('button', { name: 'Tải file mẫu' })).toBeNull()
})

it('fills in specs from a file, after showing what it would change', async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  api.on['GET /v1/products'] = () => page([])
  api.on['GET /v1/channels'] = () => page([])
  api.on['POST /v1/products/specs'] = (body) => {
    const { addValues, clear } = body as { addValues: boolean; clear: boolean }
    return {
      products: addValues ? 2 : 1,
      cells: 2,
      changes: clear
        ? [{ line: 2, title: 'Tee', spec: 'Kiểu cổ', from: 'Cổ tròn', to: '' }]
        : [{ line: 2, title: 'Tee', spec: 'Chất liệu', from: '', to: 'Linen' }],
      skipped: 1,
      problems: [{ line: 3, spec: 'Kiểu cổ', message: 'Chỉ chọn được một giá trị.' }],
      newValues: [{ spec: 'Chất liệu', names: ['Đũi'] }],
    }
  }
  await openApp('/products')
  await user.click(await screen.findByRole('button', { name: 'Nhập từ Excel' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Thông số của sản phẩm' }))
  const dialog = await screen.findByRole('dialog', { name: 'Nhập thông số từ Excel' })
  const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!

  await user.upload(input, new File(['no'], 'hong.xlsx'))
  expect((await within(dialog).findByRole('alert')).textContent).toContain('Không đọc được')

  const { writeXlsx } = await import('../lib/xlsx')
  const file = writeXlsx(
    ['Mã sản phẩm', 'Sản phẩm', 'Chất liệu', 'Giá sỉ'],
    [
      [1, 'Tee', 'Linen', 5],
      [2, 'Coat', 'Đũi', 6],
    ],
  )
  await user.upload(input, new File([file], 'thong-so.xlsx'))
  await within(dialog).findByText('Sẽ đổi 2 ô của 1 sản phẩm. Bỏ qua 1 chỗ có lỗi.')
  expect(within(dialog).getByText(/^Bỏ qua cột.*Giá sỉ/)).toBeTruthy()
  expect(within(dialog).getByText('Chỉ chọn được một giá trị.')).toBeTruthy()
  await user.click(within(dialog).getByRole('checkbox', { name: /^Thêm 1 giá trị mới/ }))
  await user.click(await within(dialog).findByRole('button', { name: 'Lưu 2 sản phẩm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  const sheet = {
    specIds: [1],
    rows: [
      { line: 2, productId: 1, title: 'Tee', cells: ['Linen'] },
      { line: 3, productId: 2, title: 'Coat', cells: ['Đũi'] },
    ],
    clear: false,
  }
  expect(sent('POST', '/v1/products/specs')).toEqual([
    { ...sheet, addValues: false, preview: true },
    { ...sheet, addValues: true, preview: true },
    { ...sheet, addValues: true, preview: false },
  ])
})
