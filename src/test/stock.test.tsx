import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { InventoryItem, StockRow } from '../features/inventory/model'
import { blankSupplier } from '../features/suppliers/model'
import type { Supplier } from '../features/suppliers/model'
import type { Transfer } from '../features/transfers/model'
import { button, choose, fakeApi, openApp, page, staff } from './app'

const names = { productId: 1, productTitle: 'Bag', variantTitle: 'Default Title', sku: 'BAG' }
const level = { available: 8, committed: 0, unavailable: 2, onHand: 10, incoming: 0 }
const row: StockRow = { id: 9, ...names, ...level, sold: 4 }
const item: InventoryItem = {
  id: 9,
  ...names,
  levels: [{ locationId: 1, location: 'Warehouse', ...level }],
  movements: [],
}
const supplier: Supplier = {
  ...blankSupplier,
  id: 4,
  name: 'Tân Bình',
  paymentTerms: 'net30',
  orderCount: 0,
  createdAt: '2026-01-01T00:00:00Z',
}
const transfer: Transfer = {
  id: 3,
  from: null,
  fromLocationId: null,
  supplier: 'Tân Bình',
  supplierId: 4,
  to: 'Shop',
  toLocationId: 2,
  purchaseOrderId: null,
  orderId: null,
  reference: 'INV-7',
  status: 'in_transit',
  expectedOn: null,
  quantity: 5,
  received: 0,
  rejected: 0,
  cancelled: 0,
  createdAt: '2026-01-01T00:00:00Z',
  closedAt: null,
  actor: 'Grace',
  lines: [
    {
      id: 31,
      inventoryItemId: 9,
      productTitle: 'Bag',
      variantTitle: 'Default Title',
      sku: 'BAG',
      quantity: 5,
      received: 0,
      rejected: 0,
      cancelled: 0,
      remaining: 5,
    },
  ],
  receipts: [],
}

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/locations'] = () =>
    page([
      { id: 1, name: 'Warehouse', priority: 1, pickup: false },
      { id: 2, name: 'Shop', priority: 2, pickup: true },
    ])
  api.on['GET /v1/inventory'] = () => page([row])
  api.on['GET /v1/inventory/9'] = () => item
  api.on['GET /v1/transfers/3'] = () => transfer
  api.on['GET /v1/suppliers'] = () => page([supplier])
})

describe('locations', () => {
  const save = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Lưu' }))

  it('are added, in an order', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/locations'] = (body) => ({ id: 3, ...(body as object) })
    await openApp('/locations')
    await user.click(await button('Thêm địa điểm'))
    await user.type(screen.getByLabelText('Tên'), 'Kho Hà Nội')
    await save(user)
    await screen.findByText('Đã lưu Kho Hà Nội.')
    expect(api.sent('POST')).toEqual([{ name: 'Kho Hà Nội', priority: 100, pickup: false }])
  })

  it('can change place in that order', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/locations/2'] = (body) => ({
      id: 2,
      name: 'Shop',
      priority: 2,
      pickup: true,
      ...(body as object),
    })
    await openApp('/locations')
    await user.click(await button('Sửa Shop'))
    await user.clear(screen.getByLabelText('Thứ tự'))
    await user.type(screen.getByLabelText('Thứ tự'), '0')
    await save(user)
    await screen.findByText('Đã lưu Shop.')
    expect(api.sent('PATCH')[0]).toEqual({ priority: 0 })
  })
})

describe('transfers', () => {
  it('order goods from a supplier and receive a part', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/transfers'] = () => transfer
    api.on['POST /v1/transfers/3/receive'] = () => ({ ...transfer, received: 2 })
    await openApp('/transfers/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Bag/ }))
    const quantity = screen.getByLabelText('Số lượng Bag')
    await user.clear(quantity)
    await user.type(quantity, '5')
    await user.click(await button('Tạo phiếu chuyển'))
    await screen.findByText('Chọn một địa điểm.')
    await choose(user, screen.getByLabelText('Đến'), 'Shop')
    await user.click(screen.getByRole('combobox', { name: 'Nhà cung cấp' }))
    await user.click(await screen.findByRole('option', { name: 'Tân Bình' }))
    await user.click(await button('Tạo phiếu chuyển'))

    await screen.findByRole('heading', { name: 'Phiếu chuyển #3' })
    await user.click(await button('Nhận hàng'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhận tại Shop' })
    const arrived = within(dialog).getByRole('textbox', { name: 'Bag' })
    await user.clear(arrived)
    await user.type(arrived, '2')
    await user.click(within(dialog).getByRole('button', { name: 'Nhận hàng' }))
    await screen.findByText('Đã nhập kho tại Shop.')
    expect(api.sent('POST')).toEqual([
      {
        key: expect.any(String),
        fromLocationId: null,
        supplierId: 4,
        toLocationId: 2,
        reference: '',
        expectedOn: '',
        draft: false,
        items: [{ inventoryItemId: 9, quantity: 5 }],
      },
      { key: expect.any(String), items: [{ lineId: 31, quantity: 2 }] },
    ])
  })

  it('count what is scanned, wherever the focus is', async () => {
    const user = userEvent.setup()
    const [line] = transfer.lines
    const lines = [
      { ...line, quantity: 2, remaining: 2 },
      { ...line, id: 32, productTitle: 'Cap', sku: 'CAP-1', quantity: 1, remaining: 1 },
    ]
    api.on['GET /v1/transfers/3'] = () => ({ ...transfer, from: 'Warehouse', lines })
    api.on['POST /v1/transfers/3/receive'] = () => transfer
    await openApp('/transfers/3')
    await user.click(await button('Nhận hàng'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhận tại Shop' })
    const quantity = (name: string) =>
      within(dialog).getByRole<HTMLInputElement>('textbox', { name }).value
    await user.click(within(dialog).getByLabelText('Quét mã SKU'))
    await user.keyboard('MUG{Enter}')
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'MUG không có trong danh sách.',
    )
    // Nothing is counted yet, so everything is still filled in.
    expect([quantity('Bag'), quantity('Cap')]).toEqual(['2', '1'])
    await user.keyboard('bag{Enter}')
    expect([quantity('Bag'), quantity('Cap')]).toEqual(['1', '0'])
    within(dialog).getByRole('button', { name: 'Hủy' }).focus()
    await user.keyboard('CAP-1{Enter}CAP-1{Enter}')
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Cap đã đủ số lượng.')
    await user.click(within(dialog).getByRole('button', { name: 'Nhận 2/3 món' }))
    await screen.findByText('Đã nhập kho tại Shop.')
    expect(api.sent('POST')).toEqual([
      {
        key: expect.any(String),
        items: [
          { lineId: 31, quantity: 1 },
          { lineId: 32, quantity: 1 },
        ],
      },
    ])
  })

  it('refuse what is broken, and take in more only when the person says so', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/transfers/3/receive'] = () => ({
      ...transfer,
      status: 'received',
      received: 6,
      rejected: 1,
      lines: [{ ...transfer.lines[0], received: 6, rejected: 1, remaining: 0 }],
      receipts: [
        {
          id: 1,
          createdAt: '2026-01-02T00:00:00Z',
          actor: 'Grace',
          lines: [
            {
              lineId: 31,
              accepted: 6,
              rejected: 1,
              cancelled: 0,
              note: 'rách',
              costBefore: 100_000,
              costAfter: 96_000,
            },
          ],
        },
      ],
    })
    const { router } = await openApp('/transfers/3?receive=true')
    const dialog = within(await screen.findByRole('dialog', { name: 'Nhận tại Shop' }))
    const arrived = dialog.getByRole<HTMLInputElement>('textbox', { name: 'Bag' })
    const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Nhận hàng' })
    await user.click(dialog.getByRole('button', { name: 'Có hàng hỏng hoặc sai, Bag' }))
    expect(arrived.value).toBe('4')
    const refused = dialog.getByRole('textbox', { name: 'Từ chối' })
    await user.clear(refused)
    await user.type(refused, '6')
    await dialog.findByText('Quá số đang về.')
    expect(submit.disabled).toBe(true)
    await user.clear(refused)
    await user.type(refused, '1')
    await user.type(dialog.getByRole('textbox', { name: 'Lý do' }), 'rách')
    await user.clear(arrived)
    await user.type(arrived, '6')
    expect(submit.disabled).toBe(true)
    await user.click(dialog.getByRole('checkbox', { name: 'Nhận dư 2 món so với phiếu' }))
    await user.click(submit)
    await screen.findByText('Đã nhập kho tại Shop.')
    expect(api.sent('POST')).toEqual([
      {
        key: expect.any(String),
        allowExtra: true,
        items: [{ lineId: 31, quantity: 6, rejected: 1, note: 'rách' }],
      },
    ])
    expect(screen.getByText(/nhận 6, từ chối 1/).textContent).toContain('100.000')
    expect(router.state.location.search).toEqual({})
  })

  it('can wait as a draft', async () => {
    const user = userEvent.setup()
    let saved: Transfer = { ...transfer, status: 'draft' }
    api.on['GET /v1/transfers/3'] = () => saved
    // The page of the sent one is there before this answers.
    const locations = api.on['GET /v1/locations']({}, new URLSearchParams())
    api.on['GET /v1/locations'] = () => new Promise((resolve) => setTimeout(resolve, 20, locations))
    api.on['PATCH /v1/transfers/3'] = (body) => {
      const { draft, reference } = body as { draft: boolean; reference: string }
      return (saved = { ...saved, reference, status: draft ? 'draft' : 'in_transit' })
    }
    await openApp('/transfers/3')
    const draftButton = await button('Lưu nháp')
    expect(draftButton.disabled).toBe(true)
    await user.type(screen.getByLabelText('Mã tham chiếu'), 'B')
    await user.click(draftButton)
    await screen.findByText('Đã lưu nháp phiếu chuyển #3.')
    await user.click(await button('Bắt đầu chuyển'))
    await button('Nhận hàng')
    await screen.findByText('Phiếu chuyển #3 đang trên đường.')
    const sent = {
      fromLocationId: null,
      supplierId: 4,
      toLocationId: 2,
      reference: 'INV-7B',
      expectedOn: '',
      items: [{ inventoryItemId: 9, quantity: 5 }],
    }
    const { fromLocationId, supplierId, toLocationId, expectedOn, lines } = transfer
    const seen = { fromLocationId, supplierId, toLocationId, expectedOn, lines }
    expect(api.sent('PATCH')).toEqual([
      { ...sent, draft: true, seen: { ...seen, reference: 'INV-7' } },
      { ...sent, draft: false, seen: { ...seen, reference: 'INV-7B' } },
    ])
  })

  it('say which order may wait for them before they are cancelled', async () => {
    api.on['GET /v1/transfers/3'] = () => ({
      ...transfer,
      from: 'Warehouse',
      supplier: null,
      orderId: 1,
      reference: '#1001',
    })
    await openApp('/transfers/3')
    await userEvent.click(await button('Hủy phiếu chuyển'))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(dialog.getByText(/Nếu đơn #1001 vẫn cần số hàng này, hãy đổi kho giao/)).toBeTruthy()
  })

  it('show a viewer no buttons', async () => {
    api.signedIn = staff(8, 'Vic', 'viewer')
    await openApp('/transfers/3')
    await screen.findByRole('heading', { name: 'Phiếu chuyển #3' })
    expect(screen.queryByRole('button', { name: 'Nhận hàng' })).toBeNull()
  })
})

it('says for how long the stock lasts, without days past a year', async () => {
  const lasting = (id: number, available: number, sold: number) => ({ ...row, id, available, sold })
  api.on['GET /v1/inventory'] = () =>
    page([
      lasting(1, 0, 5),
      lasting(2, 1, 8),
      lasting(3, 14, 30),
      lasting(4, 365, 30),
      lasting(5, 366, 30),
      lasting(6, 5, 0),
    ])
  await openApp('/inventory')
  const table = await screen.findByRole('table')
  const index = within(table)
    .getAllByRole('columnheader')
    .findIndex(({ textContent }) => textContent === 'Đủ bán')
  const cells = within(table)
    .getAllByRole('row')
    .slice(1)
    .map((line) => within(line).getAllByRole('cell')[index])
  expect(cells.map(({ textContent }) => textContent)).toEqual([
    '0 ngày',
    '3 ngày',
    '14 ngày',
    '365 ngày',
    'Hơn 1 năm',
    '–',
  ])
  // Only what runs out within two weeks stands out.
  expect(cells.map((cell) => cell.querySelector('.text-warning') !== null)).toEqual([
    false,
    true,
    false,
    false,
    false,
    false,
  ])
})

describe('stock set aside', () => {
  it('goes back on sale, but never more than there is', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/inventory/9/set-aside'] = () => item
    await openApp('/inventory/9')
    await user.click(await button('Giữ lại'))
    const dialog = await screen.findByRole('dialog', { name: 'Giữ hàng lại' })
    await choose(user, within(dialog).getByLabelText('Việc cần làm'), 'Đưa ra bán lại')
    const howMany = within(dialog).getByLabelText('Số lượng')
    const submit = within(dialog).getByRole('button', { name: 'Đưa ra bán' })
    await user.type(howMany, '3')
    expect(submit).toHaveProperty('disabled', true)
    await user.clear(howMany)
    await user.type(howMany, '2')
    await user.click(submit)
    await screen.findByText('Đã đưa ra bán lại.')
    expect(api.sent('POST')).toEqual([
      { key: expect.any(String), locationId: 1, delta: -2, reason: 'quality_check' },
    ])
  })
})

describe('counting stock', () => {
  it('sends what differs, with the stock it was compared with, and names what was refused', async () => {
    const user = userEvent.setup()
    const cap = { ...row, id: 10, productTitle: 'Cap', sku: 'CAP', onHand: 4 }
    const mug = { ...row, id: 11, productTitle: 'Mug', sku: 'MUG', onHand: 1200 }
    api.on['GET /v1/inventory'] = () => page([row, cap, mug])
    api.on['POST /v1/inventory/counts'] = () => ({
      results: [
        { id: 9, error: null },
        { id: 10, error: 'Tồn vừa đổi thành 3.' },
      ],
    })
    await openApp('/inventory/count')
    const cells = within(await screen.findByRole('grid', { name: 'Số đếm được' })).getAllByRole(
      'gridcell',
    )
    await user.click(cells[3])
    await user.keyboard('12{Enter}5{Enter}1,200{Enter}')
    await screen.findByText('Đã đếm 3 mặt hàng, 2 lệch so với hệ thống.')
    expect(cells[3].textContent).toBe('12thừa 2')
    expect(cells[11].textContent).toBe('1.200khớp')
    await user.click(await button('Cập nhật tồn kho'))
    await screen.findByText('Cap: Tồn vừa đổi thành 3.')
    expect(api.sent('POST')).toEqual([
      {
        key: expect.any(String),
        locationId: 1,
        reason: 'correction',
        items: [
          { id: 9, was: 10, counted: 12 },
          { id: 10, was: 4, counted: 5 },
        ],
      },
    ])
  })

  it('asks before going back to the first location throws the counts away', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/inventory/count')
    const place = await screen.findByLabelText('Địa điểm')
    await choose(user, place, 'Shop')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ locationId: 2 }))
    const grid = await screen.findByRole('grid', { name: 'Số đếm được' })
    await waitFor(() => expect(grid.closest('[inert]')).toBeNull())
    await user.click(within(grid).getAllByRole('gridcell')[3])
    await user.keyboard('12{Enter}')
    await screen.findByText('Đã đếm 1 mặt hàng, 1 lệch so với hệ thống.')
    router.history.back()
    await screen.findByRole('alertdialog', { name: 'Bỏ các thay đổi chưa lưu?' })
    expect(place.textContent).toContain('Shop')
  })

  it('does not save what is no number', async () => {
    const user = userEvent.setup()
    await openApp('/inventory/count')
    const grid = await screen.findByRole('grid', { name: 'Số đếm được' })
    await user.click(within(grid).getAllByRole('gridcell')[3])
    await user.keyboard('-1{Enter}')
    await screen.findByText('Nhập từ 0 đến 1.000.000.')
    expect((await button('Cập nhật tồn kho')).disabled).toBe(true)
  })
})
