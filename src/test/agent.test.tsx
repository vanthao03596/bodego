import { screen } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { beforeEach, expect, it } from 'vitest'

import { fakeApi, openApp, page, staff } from './app'
import { bag, variant } from './catalog'
import { fakeLibrary, image } from './media'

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
      steps: [{ ref: 'Xóa Ann Lee?', action: 'press', args: ['Xóa'] }],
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
  api.on['GET /v1/categories'] = () => page([])
  api.on['GET /v1/products/1'] = () => ({
    ...bag,
    options: [{ name: 'Size', display: 'buttons', values: ['Small', 'Large'] }],
    variants: ['Small', 'Large'].map((size, index) => ({
      ...variant,
      id: index + 1,
      title: size,
      optionValues: [size],
    })),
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

it('an agent can find every control of the media library, and choose an image', async () => {
  fakeLibrary(api, {
    images: [image('a', { name: 'Áo' }), image('b', { name: 'Balo' })],
    folders: [{ id: 1, parentId: null, name: 'Mùa hè' }],
  })
  await openApp('/media')
  await screen.findByRole('option', { name: 'Áo' })
  const controls = agent.snapshot().filter(({ offPage }) => !offPage)
  // The one without a name is the menu of the right mouse button, which each image has a button for too.
  expect(controls.filter(({ label }) => !label)).toMatchObject([{ component: 'menu' }])
  const board = controls.find(({ label }) => label === 'Thư viện ảnh')
  expect(board).toMatchObject({ items: [{ label: 'Áo' }, { label: 'Balo' }] })
  expect(
    await agent.act({ steps: [{ ref: 'Thư viện ảnh', action: 'setValue', args: [['Balo']] }] }),
  ).toMatchObject({ ok: true })
  await screen.findByRole('button', { name: 'Thay ảnh' })
})
