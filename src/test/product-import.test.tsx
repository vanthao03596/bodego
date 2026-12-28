import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { expect, it } from 'vitest'

import { fakeApi, openApp, staff } from './app'

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

it('adds the products of a file, and keeps what is wrong with the others on screen', async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  const api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/products'] = () => page([])
  api.on['GET /v1/categories'] = () => page([])
  api.on['GET /v1/channels'] = () => page([{ id: 4, name: 'Website', productCount: 0 }])
  api.on['GET /v1/locations'] = () =>
    page([
      { id: 1, name: 'Kho chính', priority: 1, pickup: false },
      { id: 2, name: 'Cửa hàng', priority: 2, pickup: false },
    ])
  let saved = false
  api.on['POST /v1/products/import'] = (body) => {
    const { preview, addCategories } = body as { preview: boolean; addCategories: boolean }
    const added = saved
    saved ||= !preview
    return {
      products: added ? 0 : 1,
      variants: added ? 0 : 1,
      stock: added ? 0 : 5,
      items: added
        ? []
        : [
            {
              line: 2,
              title: 'Áo thun',
              category: addCategories ? 'Áo' : '',
              options: [{ name: 'Size', values: ['M', 'L'] }],
              variants: 1,
              minPrice: 199_000,
              maxPrice: 199_000,
              stock: 5,
            },
          ],
      existing: added ? 1 : 0,
      existingTitles: added ? ['Áo thun'] : [],
      skipped: 1,
      problems: [{ line: 3, column: 'price', message: '“199k” không phải là số tiền.' }],
      problemCount: 1,
      newCategories: added ? [] : ['Áo'],
    }
  }
  const { router } = await openApp('/products?q=len')
  await user.click(await screen.findByRole('button', { name: 'Nhập từ Excel' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Sản phẩm mới' }))
  const dialog = await screen.findByRole('dialog', { name: 'Nhập sản phẩm từ Excel' })

  const { writeXlsx } = await import('../lib/xlsx')
  const file = writeXlsx(
    ['Tên sản phẩm', 'Danh mục', 'Giá', 'Tồn kho', 'Màu vải'],
    [
      ['Áo thun', 'Áo', 199_000, 5, 'Đen'],
      ['Mũ len', '', '199k', null, ''],
    ],
  )
  await user.upload(
    dialog.querySelector<HTMLInputElement>('input[type="file"]')!,
    new File([file], 'hang-moi.xlsx'),
  )
  await within(dialog).findByText(
    'Sẽ thêm 1 sản phẩm với 1 biến thể, tồn kho 5. Bỏ qua 1 sản phẩm có lỗi.',
  )
  expect(within(dialog).getByText(/^Bỏ qua cột.*Màu vải/)).toBeTruthy()
  expect(within(dialog).getByText('Dòng 3, Giá:')).toBeTruthy()
  await user.click(within(dialog).getByRole('checkbox', { name: /^Tạo 1 danh mục mới/ }))
  await within(dialog).findByRole('cell', { name: 'Áo' })
  await user.click(within(dialog).getByRole('checkbox', { name: 'Website' }))
  await user.click(within(dialog).getByRole('combobox', { name: 'Nhập tồn kho vào' }))
  await user.click(await screen.findByRole('option', { name: 'Cửa hàng' }))
  await user.click(within(dialog).getByRole('button', { name: 'Thêm 1 sản phẩm' }))

  await within(dialog).findByText(/^Không có sản phẩm nào để thêm\. Bỏ qua 1 sản phẩm có lỗi/)
  expect(within(dialog).getByText('Bỏ qua 1 sản phẩm đã có trong cửa hàng: Áo thun.')).toBeTruthy()
  expect(within(dialog).getByText('Dòng 3, Giá:')).toBeTruthy()
  await user.click(within(dialog).getByRole('button', { name: 'Đóng' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  // The new ones come first.
  expect(router.state.location.search).toMatchObject({ sort: 'id', dir: 'desc' })
  expect(router.state.location.search).not.toHaveProperty('q')

  const bodies = api.requests
    .filter(({ path }) => path === '/v1/products/import')
    .map(({ body }) => body)
  const sheet = {
    rows: [
      { line: 2, title: 'Áo thun', category: 'Áo', price: '199000', stock: '5' },
      { line: 3, title: 'Mũ len', price: '199k' },
    ],
    status: 'draft',
  }
  const chosen = { ...sheet, addCategories: true, channelIds: [4], locationId: 2 }
  expect(bodies).toEqual([
    { ...sheet, addCategories: false, channelIds: [], locationId: 1, preview: true },
    { ...sheet, addCategories: true, channelIds: [], locationId: 1, preview: true },
    { ...chosen, preview: false },
    { ...chosen, preview: true },
  ])
})
