import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { ContentInput, OwnPage, PageDetails, PageRow } from '../features/website/model'
import { button, choose, fakeApi, openApp, page, problem, staff } from './app'
import { block } from './website'

const about: OwnPage = {
  id: 1,
  title: 'Giới thiệu',
  handle: 'gioi-thieu',
  address: 'gioi-thieu',
  description: '',
  showTitle: true,
  inFooter: true,
  policy: '',
  visible: true,
  publishedAt: '2026-12-01T00:00:00Z',
  draft: null,
  schedule: null,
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
    schedule: null,
    webUrl: 'https://shop.example',
  })
  api.on['GET /v1/website-versions/0'] = () => ({
    ...look,
    blocks: [block(3, 'picture', { imageId: 'linen' })],
  })
  api.on['GET /v1/store/shop'] = () => ({
    returnDays: 7,
    returnsOnline: true,
    deliveries: [],
    paymentMethods: ['cod'],
  })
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
      blocks: blocks.map(({ type, title, body, items, html }, index) =>
        block(-1 - index, type, { title, body, items, html }),
      ),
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
  it('start with a template, and nobody sees them yet', async () => {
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
    // Each comes with a name, until someone types another one.
    const name = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Tên trang' })
    await user.click(within(dialog).getByRole('radio', { name: /^Chính sách đổi trả/ }))
    expect(name.value).toBe('Chính sách đổi trả')
    await user.clear(name)
    await user.type(name, 'Ngày hội linen')
    await user.click(within(dialog).getByRole('radio', { name: /^Landing page sale/ }))
    expect(name.value).toBe('Ngày hội linen')
    await user.click(within(dialog).getByRole('button', { name: 'Tạo trang' }))

    await screen.findByText('Bản nháp, khách chưa thấy. Grace lưu 14:05 30/12/2026')
    expect(router.state.location.pathname).toBe('/website/pages/2')
    expect(api.sent('POST')).toMatchObject([
      {
        title: 'Ngày hội linen',
        showTitle: false,
        blocks: [
          { id: 0, type: 'banner', banners: [{ id: 0, imageId: 'linen' }] },
          { id: 0, type: 'countdown' },
          { id: 0, type: 'products' },
          { id: 0, type: 'questions' },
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

  it('ask for what a template left open, until customers have seen it', async () => {
    const user = userEvent.setup()
    const open = block(1, 'text', { title: 'Từ năm [năm]', body: '[Tên] và [tên]' })
    pages = [{ ...about, visible: false, publishedAt: null, blocks: [open] }]
    await openApp('/website/pages/1')
    await screen.findByText('Còn 3 chỗ cần điền')
    await publish(user)
    await screen.findByRole('alertdialog', { name: 'Còn 3 chỗ chưa điền. Vẫn đăng?' })
    screen.getByText('Khách sẽ đọc nguyên văn những chỗ như [năm].')
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Điền tiếp' }),
    )
    const title = await box('Tiêu đề')
    await waitFor(() => expect(document.activeElement).toBe(title))
    expect(title.value.slice(title.selectionStart ?? 0, title.selectionEnd ?? 0)).toBe('[năm]')
    await type('Tiêu đề', 'Từ năm 2019')
    screen.getByText('Còn 2 chỗ cần điền')
    expect(api.sent('PATCH')).toEqual([])

    await publish(user)
    await user.click(await button('Vẫn đăng'))
    await screen.findByText(/^Đã đăng/)
    expect(api.sent('PATCH')).toMatchObject([{ blocks: [{ title: 'Từ năm 2019' }] }])
  })

  it('have nothing left to save once a draft was published as it is', async () => {
    const user = userEvent.setup()
    const page = { ...about, blocks: [block(1, 'text', { title: 'Từ 2019' })] }
    pages = [{ ...page, visible: false, publishedAt: null }]
    // Publishing a draft gives new ids to its blocks.
    api.on['PATCH /v1/website-pages/1'] = () => {
      pages = [{ ...page, visible: true, blocks: [block(7, 'text', { title: 'Từ 2019' })] }]
      // The editor knows the page before the saving is done, which waits for the list.
      api.on['GET /v1/website-pages'] = () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(pages.map(rowOf)), 50)
        })
      return pages[0]
    }
    await openApp('/website/pages/1')
    await publish(user)
    await screen.findByText(/^Đã đăng/)
    screen.getByText('Khách đang thấy bản này')
    expect(await button('Đăng')).toHaveProperty('disabled', true)
  })

  it('can take the place of what the website says about the settings', async () => {
    const user = userEvent.setup()
    await openApp('/website/pages/1')
    await user.click(await screen.findByRole('tab', { name: 'Thông tin trang' }))
    screen.getByRole('checkbox', { name: 'Thêm link ở chân trang' })
    await choose(
      user,
      screen.getByRole('combobox', { name: 'Thay cho trang có sẵn' }),
      'Đổi trả và hoàn tiền',
    )
    // It's there anyway.
    expect(screen.queryByRole('checkbox', { name: 'Thêm link ở chân trang' })).toBeNull()
    await publish(user)
    await screen.findByText(/^Đã đăng/)
    expect(api.sent('PATCH')).toMatchObject([{ policy: 'returns', seen: { policy: '' } }])
    await user.click(screen.getByRole('button', { name: 'Đổi trang: Giới thiệu' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Quản lý trang riêng' }))
    within(await screen.findByRole('row', { name: /Giới thiệu/ })).getByText('Trang chính sách')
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
    pages = [{ ...about, publishedAt: null, blocks: [block(1, 'text', { title: '[Tên]' })] }]
    const { router } = await openApp('/website/pages')
    const link = await screen.findByRole('link', { name: 'Giới thiệu' })
    expect(screen.queryByRole('button', { name: 'Thêm trang' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Thao tác với/ })).toBeNull()
    await userEvent.click(link)
    await userEvent.click(await screen.findByRole('tab', { name: 'Thông tin trang' }))
    expect(await box('Tên trang')).toHaveProperty('disabled', true)
    expect(screen.queryByRole('button', { name: 'Điền tiếp' })).toBeNull()
    expect(router.state.location.pathname).toBe('/website/pages/1')
  })
})
