import { screen } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { beforeEach, expect, it } from 'vitest'

import { fakeApi, openApp, staff } from './app'

/*
 * ui-sdk lets an AI agent read and use its parts by name. This keeps the shared
 * fields and dialogs usable that way, and what can't be undone out of its reach.
 */

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  approve = false
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
})

it('an agent can find every control of a form, and fill it in', async () => {
  await openApp('/users/1/edit')
  await screen.findByRole('textbox', { name: 'Tên' })

  const controls = agent
    .snapshot()
    .filter(({ offPage, component }) => !offPage && component !== 'more' && component !== 'closed')
  expect(controls.filter(({ label }) => !label)).toEqual([])
  expect(controls.map(({ label }) => label)).toEqual(
    expect.arrayContaining(['Tên', 'Email', 'Vai trò', 'Trạng thái', 'Lưu thay đổi']),
  )

  const filled = await agent.act({
    steps: [
      { ref: 'Tên', action: 'setValue', args: ['Ann Marie'] },
      { ref: 'Vai trò', action: 'setValue', args: ['Biên tập viên'] },
    ],
  })
  expect(filled).toMatchObject({ ok: true })

  const saved = await agent.act({ steps: [{ ref: 'Lưu thay đổi', action: 'press' }] })
  expect(saved).toMatchObject({ ok: true })
  await screen.findByRole('heading', { name: 'Ann Marie' })
  expect(api.user).toMatchObject({ name: 'Ann Marie', role: 'Biên tập viên' })
})

it('an agent needs a person to delete', async () => {
  await openApp('/users/1')
  await screen.findByRole('button', { name: 'Xóa' })
  await agent.act({ steps: [{ ref: 'Xóa', action: 'press' }] })
  await screen.findByRole('alertdialog', { name: 'Xóa Ann Lee?' })
  const confirm = () =>
    agent.act({
      steps: [{ ref: 'Xóa Ann Lee?', action: 'press', args: ['Xóa nhân viên'] }],
    })

  expect((await confirm()).ok).toBe(false)
  expect(api.deleted).toBe(false)

  approve = true
  const allowed = await confirm()
  expect(allowed).toMatchObject({ ok: true })
  await screen.findByText('Đã xóa Ann Lee.')
  expect(api.deleted).toBe(true)
})

it('an agent can find every control of the variants, and set a price', async () => {
  const variant = (id: number, size: string) => ({
    id,
    title: size,
    imageId: null,
    optionValues: [size],
    price: 100_000,
    compareAtPrice: null,
    sku: size,
    unitCost: null,
    weightG: 0,
    tracked: false,
    requiresShipping: true,
    taxable: true,
    oversell: false,
    inventoryItemId: id,
    available: 0,
  })
  const none = () => ({ items: [], total: 0, page: 1, pageSize: 100, pageCount: 0 })
  api.on['GET /v1/channels'] = none
  api.on['GET /v1/categories'] = none
  api.on['GET /v1/products/1'] = () => ({
    id: 1,
    title: 'Bag',
    handle: 'bag',
    status: 'active',
    description: '',
    images: [],
    specs: [],
    attributes: {},
    options: [{ name: 'Size', display: 'buttons', values: ['Small', 'Large'] }],
    variants: [variant(1, 'Small'), variant(2, 'Large')],
    categoryId: null,
    channels: [],
  })
  await openApp('/products/1')
  await screen.findByLabelText('Giá, Small')

  const controls = agent
    .snapshot()
    .filter(({ offPage, component }) => !offPage && component !== 'more' && component !== 'closed')
  expect(controls.filter(({ label }) => !label)).toEqual([])
  expect(controls.map(({ label }) => label)).toEqual(
    expect.arrayContaining(['Giá trị Small', 'Chọn Small', 'Giá, Small', 'Chi tiết Small']),
  )
  const priced = await agent.act({
    steps: [{ ref: 'Giá, Large', action: 'setValue', args: ['120000'] }],
  })
  expect(priced).toMatchObject({ ok: true })
  expect(screen.getByLabelText('Giá, Large')).toHaveProperty('value', '120.000')
})
