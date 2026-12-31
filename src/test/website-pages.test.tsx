import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { ContentInput, OwnPage, PageDetails, PageRow } from '../features/website/model'
import { button, fakeApi, openApp, page, problem, staff } from './app'
import { block } from './website'

const about: OwnPage = {
  id: 1,
  title: 'Giới thiệu',
  handle: 'gioi-thieu',
  address: 'gioi-thieu',
  description: '',
  showTitle: true,
  inFooter: true,
  visible: true,
  publishedAt: '2026-12-01T00:00:00Z',
  draft: null,
  webUrl: 'https://shop.example',
  blocks: [block(1, 'text', { title: 'Vì sao là linen' })],
}
const look = { logoImageId: null, brandColor: '#2b3a63', groundColor: '#f3f1ec', fonts: 'modern' }

let api: ReturnType<typeof fakeApi>
let pages: Array<OwnPage>
const rowOf = ({ blocks: _blocks, address, draft, ...one }: OwnPage) =>
  ({ ...one, handle: address, draft: draft !== null }) satisfies PageRow
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  pages = [about]
  api.on['GET /v1/website-settings'] = () => ({
    ...look,
    blocks: [],
    draft: null,
    webUrl: 'https://shop.example',
  })
  api.on['GET /v1/website-versions/0'] = () => ({ ...look, blocks: [] })
  api.on['GET /v1/website-pages'] = () => page(pages.map(rowOf))
  api.on['GET /v1/website-pages/1'] = () => pages.find(({ id }) => id === 1) ?? problem(404, '')
  api.on['GET /v1/website-pages/2'] = () => pages.find(({ id }) => id === 2) ?? problem(404, '')
  api.on['POST /v1/website-pages'] = (body) => {
    const { title, showTitle, blocks } = body as ContentInput<PageDetails>
    const one: OwnPage = {
      ...about,
      id: 2,
      title,
      showTitle,
      handle: 'ngay-hoi-linen',
      address: 'ngay-hoi-linen',
      inFooter: false,
      visible: false,
      publishedAt: null,
      draft: { savedAt: '2026-12-30T07:05:00Z', savedBy: 'Grace' },
      blocks: blocks.map(({ type }, index) => block(-1 - index, type)),
    }
    pages.push(one)
    return one
  }
  api.on['PATCH /v1/website-pages/1'] = (body) => {
    const { seen: _seen, blocks: _blocks, ...changes } = body as Partial<OwnPage> & { seen: object }
    pages = pages.map((one) =>
      one.id === 1
        ? { ...one, ...changes, address: changes.handle ?? one.address, visible: true }
        : one,
    )
    return pages[0]
  }
})
const box = (name: string) => screen.findByRole<HTMLInputElement>('textbox', { name })
const type = async (name: string, value: string) =>
  fireEvent.change(await box(name), { target: { value } })
const publish = async (user: ReturnType<typeof userEvent.setup>) => user.click(await button('Đăng'))

describe("The shop's own pages", () => {
  it('start with a name and ready blocks, and nobody sees them yet', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/website/pages')
    await screen.findByRole('link', { name: 'Giới thiệu' })
    expect(screen.getByRole('link', { name: '/trang/gioi-thieu' })).toHaveProperty(
      'href',
      'https://shop.example/trang/gioi-thieu',
    )
    await user.click(screen.getByRole('button', { name: 'Thêm trang' }))
    const dialog = await screen.findByRole('dialog', { name: 'Thêm trang' })
    await user.click(within(dialog).getByRole('button', { name: 'Tạo trang' }))
    within(dialog).getByText('Nhập tên trang.')
    expect(api.sent('POST')).toEqual([])
    await user.type(within(dialog).getByRole('textbox', { name: 'Tên trang' }), 'Ngày hội linen')
    await user.click(within(dialog).getByRole('radio', { name: /^Landing page/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Tạo trang' }))

    await screen.findByText('Bản nháp, khách chưa thấy. Grace lưu 14:05 30/12/2026')
    expect(router.state.location.pathname).toBe('/website/pages/2')
    expect(api.sent('POST')).toMatchObject([
      {
        title: 'Ngày hội linen',
        showTitle: false,
        blocks: [
          { id: 0, type: 'banner' },
          { id: 0, type: 'products' },
          { id: 0, type: 'picture' },
          { id: 0, type: 'promises' },
        ],
      },
    ])
    await user.click(screen.getByRole('button', { name: 'Đổi trang: Ngày hội linen' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Quản lý trang riêng' }))
    const row = await screen.findByRole('row', { name: /Ngày hội linen/ })
    within(row).getByText('Chưa đăng')
    expect(within(row).queryByRole('link', { name: '/trang/ngay-hoi-linen' })).toBeNull()
  })

  it('have an address that follows the name until customers know it', async () => {
    const user = userEvent.setup()
    pages = [{ ...about, visible: false, publishedAt: null }]
    await openApp('/website/pages/1')
    await user.click(await screen.findByRole('tab', { name: 'Thông tin trang' }))
    await type('Tên trang', 'Về chúng tôi')
    expect((await box('Đường dẫn')).value).toBe('ve-chung-toi')
    await type('Đường dẫn', 'Về shop')
    await type('Tên trang', 'Về tiệm')
    expect((await box('Đường dẫn')).value).toBe('Về shop')
    await user.click(screen.getByRole('tab', { name: 'Khối' }))
    await publish(user)
    // Its settings open, wherever someone was.
    await screen.findByText(/^Chỉ dùng chữ thường không dấu/)
    expect(api.sent('PATCH')).toEqual([])

    await type('Đường dẫn', 've-shop')
    await publish(user)
    await screen.findByText(/^Đã đăng/)
    expect(api.sent('PATCH')).toMatchObject([
      { title: 'Về tiệm', handle: 've-shop', seen: { title: 'Giới thiệu' } },
    ])
  })

  it('keep the address that customers know, unless someone changes it', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/website-pages/1'] = () =>
      problem(409, 'Có lỗi.', { handle: 'Trang Chọn size đã dùng địa chỉ này.' })
    await openApp('/website/pages/1')
    await user.click(await screen.findByRole('tab', { name: 'Thông tin trang' }))
    await type('Tên trang', 'Về chúng tôi')
    expect((await box('Đường dẫn')).value).toBe('gioi-thieu')
    await type('Đường dẫn', 'chon-size')
    screen.getByText('Địa chỉ cũ /trang/gioi-thieu vẫn dẫn tới trang này.')
    await publish(user)
    await screen.findByText('Trang Chọn size đã dùng địa chỉ này.')
    await type('Đường dẫn', 'chon-size-ao')
    expect(screen.queryByText('Trang Chọn size đã dùng địa chỉ này.')).toBeNull()
  })

  it('can be hidden from customers, copied and deleted', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/website-pages/1/hide'] = () => {
      pages = [{ ...about, visible: false }]
      return pages[0]
    }
    api.on['DELETE /v1/website-pages/1'] = () => {
      pages = pages.filter(({ id }) => id !== 1)
      return null
    }
    await openApp('/website/pages')
    const act = async (item: string) => {
      await user.click(await screen.findByRole('button', { name: 'Thao tác với Giới thiệu' }))
      await user.click(await screen.findByRole('menuitem', { name: item }))
    }
    await act('Nhân bản')
    await screen.findByText('Đã nhân bản Giới thiệu. Khách chưa thấy bản sao.')
    expect(api.sent('POST')).toMatchObject([
      { title: 'Giới thiệu (bản sao)', inFooter: false, blocks: [{ id: 0, type: 'text' }] },
    ])
    expect(api.sent('POST')[0]).not.toHaveProperty('handle')

    await act('Ẩn trang')
    await user.click(await button('Ẩn trang'))
    await screen.findByText('Đã ẩn Giới thiệu. Khách không mở được nữa.')
    await screen.findByText('Đang ẩn')
    await act('Xóa trang')
    await user.click(await button('Xóa trang'))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Giới thiệu' })).toBeNull())
  })

  it('are where banners and buttons can lead', async () => {
    const user = userEvent.setup()
    pages.push({ ...about, id: 2, title: 'Chọn size', visible: false, publishedAt: null })
    for (const path of ['categories', 'collections', 'products']) {
      api.on[`GET /v1/${path}`] = () => page([])
    }
    await openApp('/website/pages/1')
    await user.click(await screen.findByRole('button', { name: /^Đoạn chữ/ }))
    await user.click(screen.getByRole('combobox', { name: 'Nút dẫn tới' }))
    await user.click(await screen.findByRole('option', { name: /^Chọn size.*Chưa đăng/ }))
    screen.getByText(/chưa đăng hoặc đang ẩn/)
    await publish(user)
    await screen.findByText(/^Đã đăng/)
    expect(api.sent('PATCH')).toMatchObject([{ blocks: [{ link: 'page', linkId: 2 }] }])
  })

  it('are only shown to people who may not change them', async () => {
    api.signedIn = staff(8, 'Heidi', 'viewer')
    const { router } = await openApp('/website/pages')
    const link = await screen.findByRole('link', { name: 'Giới thiệu' })
    expect(screen.queryByRole('button', { name: 'Thêm trang' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Thao tác với/ })).toBeNull()
    await userEvent.click(link)
    await userEvent.click(await screen.findByRole('tab', { name: 'Thông tin trang' }))
    expect(await box('Tên trang')).toHaveProperty('disabled', true)
    expect(router.state.location.pathname).toBe('/website/pages/1')
  })
})
