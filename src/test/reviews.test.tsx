import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Review } from '../features/reviews/model'
import { button, choose, fakeApi, openApp, page, problem, staff } from './app'

let api: ReturnType<typeof fakeApi>
let reviews: Array<Review>
let asked: URLSearchParams

const review = (id: number, more: Partial<Review> = {}): Review => ({
  id,
  productId: 7,
  title: 'Áo thun',
  imageId: null,
  variants: ['Đen / M'],
  orderId: 1100 + id,
  orderNumber: `#${1100 + id}`,
  rating: 5,
  fit: 'right',
  body: 'Vải mát.',
  author: 'Thu H.',
  photos: [],
  status: 'waiting',
  reason: '',
  reply: '',
  writtenAt: '2026-12-30T02:00:00Z',
  ...more,
})
const rowOf = async (text: string) => {
  const row = (await screen.findByText(text)).closest('tr')
  if (!row) throw new Error(`no row says ${text}`)
  return within(row)
}

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(1, 'Ada')
  reviews = [
    review(1),
    review(2, { rating: 1, body: 'Giao nhầm màu.', author: '', fit: '' }),
    review(3, { status: 'published', body: 'Rất đẹp.', reply: 'Cảm ơn bạn.' }),
    review(4, { status: 'declined', body: 'Vay tiền nhanh.', reason: 'spam' }),
  ]
  const waiting = () => reviews.filter(({ status }) => status === 'waiting').length
  api.on['GET /v1/reviews'] = (_body, query) => {
    asked = query
    const status = query.get('status')
    return page(reviews.filter((one) => !status || one.status === status))
  }
  api.on['GET /v1/reviews/counts'] = () => ({ waiting: waiting() })
  for (const { id } of reviews) {
    api.on[`PATCH /v1/reviews/${id}`] = (body) => {
      const { writtenAt, ...answer } = body as Partial<Review>
      const old = reviews.find((one) => one.id === id)
      if (!old || old.writtenAt !== writtenAt) {
        return problem(409, 'Khách vừa sửa đánh giá này. Xem lại rồi duyệt.')
      }
      const next = { ...old, ...answer }
      reviews = reviews.map((one) => (one.id === id ? next : one))
      return next
    }
  }
})

describe('The reviews page', () => {
  it('starts with those that wait, and publishes one', async () => {
    const user = userEvent.setup()
    await openApp('/reviews')
    const row = await rowOf('Vải mát.')
    row.getByRole('img', { name: '5 sao' })
    row.getByText('Mặc vừa')
    row.getByRole('link', { name: 'Đơn #1101' })
    expect(screen.queryByText('Rất đẹp.')).toBeNull()
    await screen.findByRole('link', { name: /2 đánh giá chờ duyệt/ })

    await user.click(row.getByRole('button', { name: 'Đăng' }))
    await screen.findByText('Đã đăng đánh giá.')
    expect(api.sent('PATCH')).toEqual([{ status: 'published', writtenAt: '2026-12-30T02:00:00Z' }])
    await waitFor(() => expect(screen.queryByText('Vải mát.')).toBeNull())
    await screen.findByRole('link', { name: /1 đánh giá chờ duyệt/ })
  })

  it('asks why one stays off the website, and a low rating is no answer', async () => {
    const user = userEvent.setup()
    await openApp('/reviews')
    const row = await rowOf('Giao nhầm màu.')
    row.getByText('Khách không ghi tên')
    await user.click(row.getByRole('button', { name: 'Không đăng' }))
    const menu = await screen.findByRole('menu')
    within(menu).getByText(/^Ít sao không phải là lý do/)
    await user.click(within(menu).getByRole('menuitem', { name: 'Lộ thông tin riêng' }))
    await screen.findByText('Đánh giá này không hiện trên website.')
    expect(api.sent('PATCH')).toMatchObject([{ status: 'declined', reason: 'private' }])

    await user.click(screen.getByRole('link', { name: 'Không đăng' }))
    ;(await rowOf('Giao nhầm màu.')).getByText('Lộ thông tin riêng')
    // It can go up after all.
    ;(await rowOf('Vay tiền nhanh.')).getByRole('button', { name: 'Đăng' })
  })

  it('publishes one that waits together with the reply', async () => {
    const user = userEvent.setup()
    await openApp('/reviews')
    await user.click((await rowOf('Giao nhầm màu.')).getByRole('button', { name: 'Trả lời' }))
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Trả lời Khách không ghi tên' }),
    )
    dialog.getByText('Giao nhầm màu.')
    const send = dialog.getByRole<HTMLButtonElement>('button', { name: 'Đăng kèm trả lời' })
    await user.type(dialog.getByLabelText('Trả lời của shop'), '  ')
    expect(send.disabled).toBe(true)
    await user.type(dialog.getByLabelText('Trả lời của shop'), 'Shop xin đổi lại. ')
    await user.click(send)
    await screen.findByText('Đã đăng đánh giá và câu trả lời.')
    expect(api.sent('PATCH')).toMatchObject([{ status: 'published', reply: 'Shop xin đổi lại.' }])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('changes and removes a reply without touching the rest', async () => {
    const user = userEvent.setup()
    await openApp('/reviews?status=published')
    await user.click(await button('Sửa trả lời'))
    await user.clear(await screen.findByLabelText('Trả lời của shop'))
    await user.click(screen.getByRole('button', { name: 'Lưu' }))
    await screen.findByText('Đã bỏ câu trả lời.')
    expect(api.sent('PATCH')).toEqual([{ reply: '', writtenAt: '2026-12-30T02:00:00Z' }])
    await button('Trả lời')
  })

  it('shows the new text when the customer changed it in the meantime', async () => {
    const user = userEvent.setup()
    await openApp('/reviews')
    const publish = (await rowOf('Vải mát.')).getByRole('button', { name: 'Đăng' })
    reviews[0] = review(1, { body: 'Giặt ra màu.', rating: 2, writtenAt: '2026-12-31T02:00:00Z' })
    await user.click(publish)
    await screen.findByText('Khách vừa sửa đánh giá này. Xem lại rồi duyệt.')
    const row = await rowOf('Giặt ra màu.')
    await user.click(row.getByRole('button', { name: 'Đăng' }))
    await screen.findByText('Đã đăng đánh giá.')
    expect(api.sent('PATCH')).toEqual([
      { status: 'published', writtenAt: '2026-12-30T02:00:00Z' },
      { status: 'published', writtenAt: '2026-12-31T02:00:00Z' },
    ])
  })

  it('finds them by stars and photos, and says so when there are none', async () => {
    const user = userEvent.setup()
    await openApp('/reviews')
    await choose(user, await screen.findByRole('combobox', { name: 'Số sao' }), '2 sao')
    await user.click(screen.getByRole('link', { name: 'Có ảnh' }))
    await waitFor(() => expect(asked.get('photos')).toBe('true'))
    expect(asked.get('rating')).toBe('2')
    expect(asked.get('status')).toBe('waiting')
    await user.click(screen.getByRole('link', { name: 'Tất cả' }))
    await screen.findByText('Rất đẹp.')
    expect(asked.has('status')).toBe(false)
    expect(asked.has('rating')).toBe(false)

    reviews = []
    await user.click(screen.getByRole('link', { name: 'Đang đăng' }))
    await screen.findByText('Chưa có đánh giá nào')
  })

  it("opens a customer's photos large, one after the other", async () => {
    const user = userEvent.setup()
    reviews = [review(1, { photos: [{ id: 'a' }, { id: 'b' }] })]
    await openApp('/reviews')
    await user.click(await button('Mở ảnh 2 của Thu H.'))
    await screen.findByRole('dialog', { name: 'Ảnh 2/2 của Thu H.' })
    await user.keyboard('{ArrowRight}')
    const first = screen.getByRole<HTMLImageElement>('img', { name: 'Ảnh 1/2 của Thu H.' })
    expect(first.getAttribute('src')).toBe('/images/a')
  })

  it('is only to read for people who may not answer', async () => {
    api.signedIn = staff(8, 'Kim', ['products.view'])
    await openApp('/reviews?status=all')
    const row = await rowOf('Vải mát.')
    row.getByText('Chờ duyệt')
    for (const name of ['Đăng', 'Trả lời', 'Không đăng']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    // Nothing waits for them, and they can't open the order.
    expect(screen.queryByRole('link', { name: /đánh giá chờ duyệt/ })).toBeNull()
    expect(row.queryByRole('link', { name: /1101/ })).toBeNull()
  })
})

describe('What waits', () => {
  it('shows on the products while their pages are closed', async () => {
    api.on['GET /v1/dashboard/todo'] = () => ({ orders: null, stock: null, reviews: 2 })
    api.signedIn = staff(8, 'Kim', ['orders.view', 'products.view', 'reviews.edit'])
    const user = userEvent.setup()
    await openApp('/dashboard')
    const menu = within(await screen.findByRole('navigation', { name: 'Chính' }))
    await menu.findByRole('link', { name: /^Sản phẩm.*2 đánh giá chờ duyệt$/ })
    await user.click(await screen.findByRole('link', { name: 'Đánh giá chờ duyệt' }))
    await screen.findByText('Vải mát.')
    await menu.findByRole('link', { name: /^Đánh giá.*2 đánh giá chờ duyệt$/ })
    // The group doesn't say it once more.
    expect(menu.getAllByRole('link', { name: /đánh giá chờ duyệt$/ })).toHaveLength(1)
  })
})
