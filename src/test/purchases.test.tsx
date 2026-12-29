import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { PurchaseItem, PurchaseOrder } from '../features/purchase-orders/model'
import { blankSupplier } from '../features/suppliers/model'
import type { Supplier } from '../features/suppliers/model'
import { choose, fakeApi, openApp, staff } from './app'

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name })

const supplier: Supplier = {
  ...blankSupplier,
  id: 4,
  name: 'Tân Bình',
  paymentTerms: 'net30',
  orderCount: 2,
  createdAt: '2026-01-01T00:00:00Z',
}
const bag: PurchaseItem = {
  id: 9,
  productTitle: 'Bag',
  variantTitle: 'Default Title',
  sku: 'BAG',
  onHand: 3,
  incoming: 0,
  supplierSku: 'TB-1',
  unitCost: 80_000,
  taxRateBps: 800,
  taxIncluded: false,
}
const cap: PurchaseItem = {
  ...bag,
  id: 10,
  productTitle: 'Cap',
  sku: 'CAP',
  supplierSku: '',
  unitCost: null,
  taxRateBps: null,
  taxIncluded: null,
}
const order: PurchaseOrder = {
  id: 12,
  name: '#PO12',
  supplier: 'Tân Bình',
  supplierId: 4,
  to: 'Shop',
  toLocationId: 2,
  reference: 'HD-1',
  note: '',
  paymentTerms: 'net30',
  status: 'ordered',
  expectedOn: null,
  taxIncluded: false,
  taxInCost: false,
  quantity: 10,
  received: 0,
  rejected: 0,
  cancelled: 0,
  goods: 800_000,
  tax: 64_000,
  total: 914_000,
  createdAt: '2026-01-01T00:00:00Z',
  orderedAt: '2026-01-01T00:00:00Z',
  actor: 'Grace',
  transferId: 3,
  charges: [{ kind: 'shipping', amount: 50_000 }],
  lines: [
    {
      id: 1,
      inventoryItemId: 9,
      productId: 1,
      productTitle: 'Bag',
      variantTitle: 'Default Title',
      sku: 'BAG',
      supplierSku: 'TB-1',
      quantity: 10,
      unitCost: 80_000,
      taxRateBps: 800,
      subtotal: 800_000,
      landedUnitCost: 85_000,
      received: 0,
      rejected: 0,
      cancelled: 0,
    },
  ],
}

let api: ReturnType<typeof fakeApi>
const sent = (verb: string) =>
  api.requests.filter(({ method }) => method === verb).map(({ body }) => body)
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/locations'] = () => page([{ id: 2, name: 'Shop', priority: 1, pickup: true }])
  api.on['GET /v1/suppliers'] = () => page([supplier])
  api.on['GET /v1/purchase-items'] = () => page([bag, cap])
  api.on['GET /v1/purchase-orders'] = () => page([order])
  api.on['GET /v1/purchase-orders/12'] = () => order
})

describe('A purchase order', () => {
  it('adds up what is typed, and is placed after asking', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/purchase-orders'] = () => order
    await openApp('/purchase-orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Nhà cung cấp' }))
    await user.click(await screen.findByRole('option', { name: 'Tân Bình' }))
    // What was agreed with the supplier, and the only place there is.
    expect(screen.getByLabelText('Hạn thanh toán').textContent).toContain('Trong 30 ngày')
    expect(screen.getByLabelText('Nhập về').textContent).toContain('Shop')

    for (const name of [/Bag/, /Cap/]) {
      await user.click(screen.getByRole('combobox', { name: 'Thêm sản phẩm' }))
      await user.click(await screen.findByRole('option', { name }))
    }
    const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
    expect(box('Mã của nhà cung cấp, Bag').value).toBe('TB-1')
    expect(box('Giá nhập, Bag').value).toBe('80.000')
    // Nobody knows the rate of the cap: as the line above it.
    expect(box('VAT (%), Cap').value).toBe('8')
    await user.clear(box('VAT (%), Cap'))
    await user.type(box('VAT (%), Cap'), '8,875')
    await user.clear(box('Số lượng, Bag'))
    await user.type(box('Số lượng, Bag'), '10')
    await user.click(await button('Đặt hàng'))
    await screen.findByText('Nhập số tiền.')
    await user.type(box('Giá nhập, Cap'), '50000')
    await user.click(await button('Thêm chi phí hoặc giảm giá'))
    await user.type(box('Số tiền'), '50000')
    // 800.000 with 8%, 50.000 with 8,875% and the shipping.
    expect(screen.getByText('Tổng cộng').nextSibling?.textContent).toMatch(/^968\.438/)

    await user.click(await button('Đặt hàng'))
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Đặt đơn nhập này?' }))
    dialog.getByText(/^11 món sẽ được tính là hàng đang về Shop\./)
    expect(sent('POST')).toEqual([])
    await user.click(dialog.getByRole('button', { name: 'Đặt hàng' }))
    await screen.findByRole('heading', { name: '#PO12' })
    expect(sent('POST')).toEqual([
      {
        key: expect.any(String),
        supplierId: 4,
        toLocationId: 2,
        reference: '',
        note: '',
        paymentTerms: 'net30',
        expectedOn: null,
        taxIncluded: false,
        taxInCost: false,
        place: true,
        lines: [
          {
            inventoryItemId: 9,
            supplierSku: 'TB-1',
            quantity: 10,
            unitCost: 80_000,
            taxRateBps: 800,
          },
          {
            inventoryItemId: 10,
            supplierSku: '',
            quantity: 1,
            unitCost: 50_000,
            taxRateBps: 887.5,
          },
        ],
        charges: [{ kind: 'shipping', amount: 50_000 }],
      },
    ])
  })

  it('starts with what the settings say about tax', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/tax-settings'] = () => ({
      taxName: 'VAT',
      rateBps: 0,
      categoryRates: [],
      salesIncluded: true,
      purchaseIncluded: true,
      purchaseInCost: true,
    })
    await openApp('/purchase-orders/new')
    const included = await screen.findByRole('checkbox', { name: 'Giá nhập đã gồm VAT' })
    expect(included.getAttribute('aria-checked')).toBe('true')
    expect(
      screen.getByRole('checkbox', { name: 'Tính VAT vào giá vốn' }).getAttribute('aria-checked'),
    ).toBe('true')
    await user.click(screen.getByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Bag/ }))
    // The last time it was 80.000 without the 8%.
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Giá nhập, Bag' }).value).toBe(
      '86.400',
    )
    const amount = (label: string) => screen.getByText(label).nextSibling?.textContent
    expect(amount('Tổng cộng')).toMatch(/^86\.400/)
    expect(amount('Trong đó VAT')).toMatch(/^6\.400/)
    await user.click(included)
    expect(amount('Tổng cộng')).toMatch(/^93\.312/)
    expect(amount('VAT')).toMatch(/^6\.912/)
  })

  it('stays a draft until it is placed', async () => {
    const user = userEvent.setup()
    let saved: PurchaseOrder = { ...order, status: 'draft', orderedAt: null, transferId: null }
    api.on['GET /v1/purchase-orders/12'] = () => saved
    api.on['PATCH /v1/purchase-orders/12'] = (body) => {
      const { reference, place } = body as { reference: string; place?: true }
      saved = { ...saved, reference, ...(place && { status: 'ordered', transferId: 3 }) }
      return saved
    }
    await openApp('/purchase-orders/12')
    const save = await button('Lưu nháp')
    expect(save.disabled).toBe(true)
    await user.type(screen.getByLabelText('Mã tham chiếu'), '2')
    await user.click(save)
    await screen.findByText('Đã lưu nháp #PO12.')
    await user.click(await button('Đặt hàng'))
    const dialog = within(await screen.findByRole('alertdialog'))
    await user.click(dialog.getByRole('button', { name: 'Đặt hàng' }))
    // Now there's something to receive.
    const receive = await screen.findByRole('link', { name: 'Nhận hàng' })
    expect(receive.getAttribute('href')).toBe('/transfers/3?receive=true')
    const [edited, placed] = sent('PATCH')
    expect(edited).toEqual({ reference: 'HD-12', seen: { reference: 'HD-1' } })
    // What was on screen is what is ordered.
    expect(placed).toMatchObject({
      place: true,
      supplierId: 4,
      lines: [{ quantity: 10 }],
      seen: { supplierId: 4, lines: [{ quantity: 10 }], charges: [{ amount: 50_000 }] },
    })
  })

  it('keeps its papers open once it is placed, and can be ordered again', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/purchase-orders/12'] = () => ({ ...order, note: 'Giao buổi sáng' })
    const { router } = await openApp('/purchase-orders/12')
    await user.click(await button('Sửa'))
    const dialog = within(await screen.findByRole('dialog', { name: 'Sửa #PO12' }))
    await user.type(dialog.getByLabelText('Ghi chú'), 'Giao buổi sáng')
    await choose(user, dialog.getByLabelText('Hạn thanh toán'), 'Chưa thỏa thuận')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await screen.findByText('Đã lưu #PO12.')
    expect(sent('PATCH')).toEqual([
      {
        note: 'Giao buổi sáng',
        paymentTerms: null,
        seen: { note: '', paymentTerms: 'net30' },
      },
    ])

    await user.click(screen.getByRole('link', { name: 'Đặt lại' }))
    await screen.findByText('Chép từ #PO12.')
    expect(router.state.location.search).toEqual({ from: 12 })
    expect(screen.getByLabelText<HTMLInputElement>('Mã tham chiếu').value).toBe('')
    expect(screen.getByLabelText<HTMLInputElement>('Số lượng, Bag').value).toBe('10')
    expect((await button('Đặt hàng')).disabled).toBe(false)
  })

  it('asks for another supplier when the last one is no longer active', async () => {
    api.on['GET /v1/suppliers'] = () => page([])
    await openApp('/purchase-orders/new?from=12')
    await screen.findByText('Chép từ #PO12.')
    expect(screen.getByLabelText<HTMLInputElement>('Số lượng, Bag').value).toBe('10')
    await userEvent.click(await button('Đặt hàng'))
    await screen.findByText('Chọn nhà cung cấp.')
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('is hidden from people who may not see what things cost', async () => {
    api.signedIn = staff(8, 'Vic', 'viewer')
    api.on['GET /v1/transfers'] = () => page([])
    await openApp('/transfers')
    const nav = within(await screen.findByRole('navigation', { name: 'Chính' }))
    await nav.findByRole('link', { name: 'Chuyển kho' })
    expect(nav.queryByRole('link', { name: 'Đơn nhập hàng' })).toBeNull()
    expect(nav.queryByRole('link', { name: 'Nhà cung cấp' })).toBeNull()
  })
})

describe('A supplier', () => {
  it('can be made while ordering', async () => {
    const user = userEvent.setup()
    const added = { ...supplier, id: 5, name: 'Hòa Bình', paymentTerms: 'cod' }
    api.on['POST /v1/suppliers'] = () => {
      api.on['GET /v1/suppliers'] = () => page([supplier, added])
      return added
    }
    await openApp('/purchase-orders/new')
    await user.type(await screen.findByRole('combobox', { name: 'Nhà cung cấp' }), 'Hòa Bình')
    await user.click(await screen.findByRole('option', { name: /Hòa Bình/ }))
    const dialog = within(await screen.findByRole('dialog'))
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await screen.findByText(/^Trả khi giao hàng/)
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Nhà cung cấp' }).value).toBe(
      'Hòa Bình',
    )
    expect(sent('POST')).toMatchObject([{ name: 'Hòa Bình' }])
  })

  it('can be chosen when there are more than fit on one page', async () => {
    api.on['GET /v1/suppliers'] = (_body, query) =>
      query.get('page') === '2'
        ? { ...page([{ ...supplier, id: 101, name: 'Zeta' }]), total: 101, page: 2, pageCount: 2 }
        : {
            ...page(Array.from({ length: 100 }, (_, id) => ({ ...supplier, id: id + 1 }))),
            total: 101,
            pageCount: 2,
          }
    await openApp('/purchase-orders/new?supplierId=101')
    const picked = await screen.findByRole('combobox', { name: 'Nhà cung cấp' })
    expect(picked).toHaveProperty('value', 'Zeta')
  })

  it('has its own page with its latest orders', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/suppliers/4'] = () => supplier
    api.on['PATCH /v1/suppliers/4'] = () => ({ ...supplier, active: false })
    await openApp('/suppliers/4')
    await screen.findByRole('link', { name: '#PO12' })
    await user.type(await screen.findByLabelText('Số điện thoại'), '028 3811')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText(/^Đã lưu/)
    expect(sent('PATCH')).toEqual([{ phone: '028 3811', seen: { phone: '' } }])
  })
})
