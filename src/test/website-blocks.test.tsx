import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { OwnPage } from '../features/website/model'
import { button, choose, fakeApi, openApp, page, staff } from './app'
import { block } from './website'

let api: ReturnType<typeof fakeApi>
let own: OwnPage
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  own = {
    id: 1,
    title: 'Hỏi đáp',
    handle: 'hoi-dap',
    address: 'hoi-dap',
    description: '',
    showTitle: true,
    inFooter: true,
    policy: '',
    visible: true,
    publishedAt: '2026-12-01T00:00:00Z',
    draft: null,
    schedule: null,
    webUrl: 'https://shop.example',
    blocks: [],
  }
  api.on['GET /v1/website-pages'] = () => page([])
  api.on['GET /v1/website-versions/0'] = () => ({
    logoImageId: null,
    brandColor: '#2b3a63',
    groundColor: '#f3f1ec',
    fonts: 'modern',
    blocks: [],
  })
  api.on['GET /v1/website-pages/1'] = () => own
  api.on['PATCH /v1/website-pages/1'] = (body) => ({ ...own, ...(body as Partial<OwnPage>) })
})
const question = (id: number, title: string, body: string) => ({
  id,
  title,
  body,
  detail: '',
  rating: 0,
  imageId: null,
})
const saved = async () => {
  await waitFor(() => expect(api.sent('PATCH')).toHaveLength(1))
  return (api.sent('PATCH') as [{ blocks: OwnPage['blocks'] }])[0].blocks
}
const write = async (name: string, value: string) =>
  fireEvent.change(await screen.findByRole('textbox', { name }), { target: { value } })
/** Adds a block of this kind to a page that has none, and opens it. */
const add = async (name: RegExp) => {
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  await openApp('/website/pages/1')
  await user.click(await button('Thêm khối'))
  const dialog = await screen.findByRole('dialog', { name: 'Thêm khối' })
  await user.click(within(dialog).getByRole('button', { name }))
  return user
}

describe('Questions', () => {
  it('open one by one, and each needs an answer', async () => {
    own.blocks = [
      block(3, 'questions', {
        title: 'Câu hỏi thường gặp',
        items: [question(8, 'Phí ship?', 'Miễn phí.'), question(9, 'Đổi hàng?', 'Trong 7 ngày.')],
      }),
    ]
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await openApp('/website/pages/1')
    await user.click(await screen.findByText('2 câu hỏi: Phí ship?'))
    expect(await screen.findByRole('textbox', { name: 'Câu hỏi' })).toHaveProperty(
      'value',
      'Phí ship?',
    )
    await user.click(await button('Thêm câu hỏi'))
    expect(document.activeElement).toBe(await screen.findByRole('textbox', { name: 'Câu hỏi' }))
    // It's one line for customers.
    await write('Câu hỏi', 'Có COD\nkhông?')
    await user.click(await button('Đăng'))
    await screen.findByText('Nhập câu trả lời.')
    expect(api.sent('PATCH')).toEqual([])

    await write('Câu trả lời', ' Có.\n\nToàn quốc. ')
    await user.click(await screen.findByRole('button', { name: /^Phí ship\?/ }))
    await user.click(await button('Xóa câu hỏi'))
    await user.click(await button('Đăng'))
    expect((await saved())[0]).toMatchObject({
      id: 3,
      items: [
        question(9, 'Đổi hàng?', 'Trong 7 ngày.'),
        question(0, 'Có COD không?', 'Có.\n\nToàn quốc.'),
      ],
    })
  })
})

describe('Reviews', () => {
  it('have a customer, what they say and their stars', async () => {
    const user = await add(/^Đánh giá của khách/)
    await write('Lời khách nói', 'Vải mát.')
    await user.click(await button('Đăng'))
    await screen.findByText('Nhập tên khách.')
    await write('Tên khách', 'Lan')
    await write('Thêm về khách', 'Hà Nội')
    await choose(user, await screen.findByRole('combobox', { name: 'Số sao' }), '5 sao')
    await user.click(await button('Đăng'))
    expect((await saved())[0]).toMatchObject({
      type: 'reviews',
      items: [
        { id: 0, title: 'Lan', body: 'Vải mát.', detail: 'Hà Nội', rating: 5, imageId: null },
      ],
    })
  })
})

describe('A video', () => {
  it('is known by its link, and says so when it is not', async () => {
    const user = await add(/^Video/)
    await user.click(await button('Đăng'))
    await screen.findByText('Dán link của video.')
    await write('Link video', 'https://vt.tiktok.com/ZSabc/')
    await screen.findByText(/^Link rút gọn của TikTok/)
    await write('Link video', 'https://shop.vn/video.mp4')
    await screen.findByText(/^Không nhận ra video nào/)
    await write(
      'Link video',
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?a=1&amp;b=2">',
    )
    const address = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    expect(await screen.findByRole('textbox', { name: 'Link video' })).toHaveProperty(
      'value',
      address,
    )
    expect(screen.getByRole('link', { name: 'Mở trên YouTube' })).toHaveProperty('href', address)
    await user.click(await button('Đăng'))
    expect((await saved())[0]).toMatchObject({ type: 'video', video: address })
  })
})

describe('A countdown', () => {
  it('starts with a week, and says when it is over', async () => {
    own.blocks = [block(3, 'countdown', { title: 'Sale tháng 1', endsAt: '2020-01-31T16:59:00Z' })]
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await openApp('/website/pages/1')
    await user.click(await screen.findByText('Đã kết thúc'))
    await screen.findByText(/^Đã kết thúc nên khách không thấy/)
    await user.click(await button('Về danh sách khối'))
    await user.click(await button('Thêm khối'))
    const dialog = await screen.findByRole('dialog', { name: 'Thêm khối' })
    await user.click(within(dialog).getByRole('button', { name: /^Đếm ngược/ }))
    await write('Tiêu đề', 'Sale tháng 2')
    expect(screen.queryByText(/^Đã kết thúc nên/)).toBeNull()
    await user.click(await button('Đăng'))
    const [old, added] = await saved()
    expect(old.endsAt).toBe('2020-01-31T16:59:00.000Z')
    // The end of a day in Vietnam.
    expect(added.endsAt).toMatch(/T16:59:00\.000Z$/)
    expect(Date.parse(added.endsAt ?? '')).toBeGreaterThan(Date.now() + 6 * 86_400_000)
  })
})
