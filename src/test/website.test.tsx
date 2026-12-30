import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WebsiteInput, WebsiteSettings } from '../features/website/model'
import type { FromPreview, ToPreview } from '../features/website/preview'
import { button, choose, fakeApi, openApp, page, problem, staff } from './app'
import { stored } from './media'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({ resizeImage: async (file: Blob) => file }))

type Block = WebsiteSettings['blocks'][number]
type Banner = Block['banners'][number]
const banner: Banner = {
  id: 4,
  visible: true,
  layout: 'split',
  imageId: 'old-image',
  phoneImageId: null,
  title: 'Linen cho ngày nắng',
  body: '',
  button: '',
  link: 'category',
  linkId: 2,
  linkTitle: 'Áo',
}
const block = (id: number, type: Block['type'], changes: Partial<Block> = {}): Block => ({
  id,
  type,
  visible: true,
  collectionId: null,
  collectionTitle: '',
  title: '',
  source: 'popular',
  look: 'grid',
  count: 8,
  categories: [],
  banners: [],
  imageId: null,
  side: 'left',
  body: '',
  button: '',
  link: 'none',
  linkId: null,
  linkTitle: '',
  ...changes,
})
const settings: WebsiteSettings = {
  logoImageId: null,
  brandColor: '#2b3a63',
  groundColor: '#f3f1ec',
  fonts: 'modern',
  blocks: [block(1, 'banner', { banners: [banner] }), block(2, 'products'), block(3, 'promises')],
  webUrl: 'https://shop.example',
}

let api: ReturnType<typeof fakeApi>
let now: WebsiteSettings
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  now = settings
  api.on['GET /v1/website-settings'] = () => now
  api.on['PATCH /v1/website-settings'] = (body) => {
    const { seen: _seen, blocks, ...changes } = body as Partial<WebsiteInput> & { seen: unknown }
    now = { ...now, ...changes }
    if (blocks) {
      let id = 10
      now.blocks = blocks.map(({ categoryIds: _categoryIds, banners, ...one }) => ({
        ...block(one.id || id++, one.type),
        ...one,
        id: one.id || id++,
        banners: banners.map((each) => ({
          ...each,
          id: each.id || id++,
          imageId: each.imageId ?? '',
          linkTitle: 'Áo',
        })),
      }))
    }
    return now
  }
  api.on['GET /v1/categories'] = () =>
    page([
      { id: 2, name: 'Áo', groups: [], productCount: 3 },
      { id: 5, name: 'Quần', groups: [], productCount: 1 },
    ])
  api.on['GET /v1/collections'] = () =>
    page([{ id: 9, title: 'Đồ linen', handle: 'do-linen', productCount: 3, conditionCount: 0 }])
  api.on['GET /v1/products'] = () => page([])
})
const saved = () => api.sent('PATCH').at(-1) as WebsiteInput & { seen: WebsiteSettings }
const rows = () =>
  within(screen.getByRole('list', { name: 'Thứ tự các khối' }))
    .getAllByRole('button')
    .filter(({ id }) => id.startsWith('website-block-'))
    .map(({ textContent }) => textContent)
const openBlock = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  user.click(await screen.findByRole('button', { name }))
const save = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Lưu' }))
const upload = async (user: ReturnType<typeof userEvent.setup>) => {
  const input = screen.getAllByRole('group', { name: 'Ảnh' })[0].querySelector('input')
  await user.upload(input as HTMLInputElement, new File(['x'], 'a.png', { type: 'image/png' }))
}

describe('The home page', () => {
  it('is put together from blocks, with every step to take back', async () => {
    const user = userEvent.setup()
    await openApp('/website')
    await user.click(await button('Thao tác với Sản phẩm'))
    await user.click(await screen.findByRole('menuitem', { name: 'Thêm khối phía trên' }))
    const dialog = await screen.findByRole('dialog', { name: 'Thêm khối' })
    await user.click(within(dialog).getByRole('button', { name: /^Sản phẩm/ }))
    await user.type(await screen.findByRole('textbox', { name: 'Tiêu đề' }), 'Mặc mát')
    await choose(user, screen.getByRole('combobox', { name: 'Lấy sản phẩm từ' }), 'Một bộ sưu tập')
    await save(user)
    await screen.findByText('Chọn một bộ sưu tập.')
    expect(api.sent('PATCH')).toEqual([])

    await user.click(screen.getByRole('combobox', { name: 'Bộ sưu tập' }))
    await user.click(await screen.findByRole('option', { name: 'Đồ linen' }))
    expect(screen.queryByText('Chọn một bộ sưu tập.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Về danh sách khối' }))
    await user.click(screen.getByRole('button', { name: 'Ẩn Cam kết' }))
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    await screen.findByText(/^Đã lưu\. Khách thấy/)
    expect(saved().blocks).toMatchObject([
      { id: 1, type: 'banner', banners: [{ id: 4, linkId: 2 }] },
      { id: 0, type: 'products', title: 'Mặc mát', source: 'collection', collectionId: 9 },
      { id: 2, type: 'products' },
      { id: 3, type: 'promises', visible: false },
    ])
    // Someone else may be changing the colors meanwhile.
    expect(Object.keys(saved().seen)).toEqual(['blocks'])

    await user.click(screen.getByRole('button', { name: 'Hoàn tác' }))
    screen.getByRole('button', { name: 'Ẩn Cam kết' })
    const undo = screen.getByRole<HTMLButtonElement>('button', { name: 'Hoàn tác' })
    while (!undo.disabled) await user.click(undo)
    expect(rows()).toHaveLength(3)
    await save(user)
    await waitFor(() => expect(saved().blocks.map(({ id }) => id)).toEqual([1, 2, 3]))
  })

  it('shows the categories that were chosen, or all', async () => {
    const user = userEvent.setup()
    now = { ...settings, blocks: [block(6, 'categories')] }
    await openApp('/website')
    await openBlock(user, /^Danh mục.*Tất cả/)
    const some = screen.getByRole('radio', { name: /^Chọn riêng/ })
    await waitFor(() => expect(some).toHaveProperty('disabled', false))
    await user.click(some)
    await user.click(screen.getByRole('checkbox', { name: 'Áo' }))
    await user.click(screen.getByRole('checkbox', { name: 'Quần' }))
    await save(user)
    await screen.findByText('Chọn ít nhất một danh mục.')
    await user.click(screen.getByRole('checkbox', { name: 'Quần' }))
    await save(user)
    await waitFor(() => expect(saved().blocks).toMatchObject([{ id: 6, categoryIds: [5] }]))
  })

  it('has banners, which need an image, a title and somewhere to lead', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    api.on['POST /v1/images'] = () => problem(422, 'Tệp này không phải là ảnh.')
    await openApp('/website')
    await openBlock(user, /^Banner/)
    await user.click(await button('Thêm banner'))
    await save(user)
    await screen.findByText('Nhập tiêu đề.')
    screen.getByText('Chọn ảnh cho banner.')

    await upload(user)
    await screen.findByText('Tệp này không phải là ảnh.')
    api.on['POST /v1/images'] = () => stored('new-image')
    await upload(user)
    await screen.findByRole('button', { name: 'Đổi ảnh' })
    expect(screen.queryByText('Tệp này không phải là ảnh.')).toBeNull()
    await user.type(screen.getByRole('textbox', { name: 'Tiêu đề' }), 'Mùa mới')
    const link = screen.getByRole('combobox', { name: 'Bấm vào thì mở' })
    await user.click(link)
    await user.click(await screen.findByRole('option', { name: 'Đồ linen' }))
    expect(link).toHaveProperty('value', 'Đồ linen')
    await save(user)
    await waitFor(() => expect(api.sent('PATCH')).toHaveLength(1))
    const { linkTitle: _linkTitle, ...old } = banner
    expect(saved().blocks[0].banners).toEqual([
      old,
      expect.objectContaining({
        id: 0,
        title: 'Mùa mới',
        imageId: 'new-image',
        link: 'collection',
        linkId: 9,
      }),
    ])
  })

  it('says when what a banner led to is gone, and lets it be deleted', async () => {
    const user = userEvent.setup()
    const lost = { ...banner, linkId: null, linkTitle: '' }
    now = { ...settings, blocks: [block(1, 'banner', { banners: [lost] })] }
    await openApp('/website')
    await user.click(await screen.findByRole('button', { name: 'Ẩn Banner' }))
    await user.click(screen.getByRole('button', { name: 'Hiện Banner' }))
    await user.click(screen.getByRole('button', { name: 'Thêm khối' }))
    const dialog = await screen.findByRole('dialog', { name: 'Thêm khối' })
    await user.click(within(dialog).getByRole('button', { name: /^Cam kết/ }))
    await save(user)
    // It opens by itself, at the field that is wrong.
    await screen.findByText('Chọn một mục trong danh sách.')
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Bấm vào thì mở' })),
    )
    await user.click(screen.getByRole('button', { name: 'Xóa banner' }))
    await screen.findByText('Thêm ít nhất một banner, hoặc ẩn khối này.')
    await user.click(screen.getAllByRole('button', { name: 'Ẩn Banner' })[0])
    await save(user)
    await waitFor(() =>
      expect(saved().blocks).toMatchObject([{ visible: false, banners: [] }, { id: 0 }]),
    )
  })

  it('tells a story with an image and texts, and says something short with texts alone', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    api.on['POST /v1/images'] = () => stored('workshop')
    now = { ...settings, blocks: [] }
    const add = async (name: RegExp) => {
      await user.click(await screen.findByRole('button', { name: /^Thêm khối/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Thêm khối' })
      await user.click(within(dialog).getByRole('button', { name }))
    }
    await openApp('/website')
    await add(/^Ảnh kèm chữ/)
    await save(user)
    await screen.findByText('Chọn ảnh cho khối này.')
    screen.getByText('Nhập tiêu đề hoặc nội dung.')
    await upload(user)
    await screen.findByRole('button', { name: 'Đổi ảnh' })
    await user.type(screen.getByRole('textbox', { name: 'Tiêu đề' }), 'Xưởng may')
    await user.click(screen.getByRole('radio', { name: 'Phải' }))
    // Without a place to lead to, there is no button to write on.
    expect(screen.queryByRole('textbox', { name: 'Chữ trên nút' })).toBeNull()
    const link = screen.getByRole('combobox', { name: 'Nút dẫn tới' })
    expect(link).toHaveProperty('value', 'Không có nút')
    await user.click(link)
    // It takes the place of what was chosen.
    await user.keyboard('linen')
    expect(link).toHaveProperty('value', 'linen')
    await user.click(await screen.findByRole('option', { name: 'Đồ linen' }))
    await user.type(screen.getByRole('textbox', { name: 'Chữ trên nút' }), 'Đọc tiếp')

    await user.click(screen.getByRole('button', { name: 'Về danh sách khối' }))
    await add(/^Đoạn chữ/)
    // What was missing is there now, and nobody has tried to save the new one.
    expect(screen.queryByText('Nhập tiêu đề hoặc nội dung.')).toBeNull()
    const body = screen.getByRole('textbox', { name: 'Nội dung' })
    // Nothing is cut off without a word.
    fireEvent.change(body, { target: { value: 'a'.repeat(1001) } })
    await save(user)
    await screen.findByText('Nhập tối đa 1.000 ký tự.')
    fireEvent.change(body, { target: { value: 'Nghỉ lễ đến mùng 5.\nHẹn gặp lại!' } })
    await save(user)
    await waitFor(() => expect(api.sent('PATCH')).toHaveLength(1))
    expect(saved().blocks).toMatchObject([
      {
        type: 'picture',
        imageId: 'workshop',
        side: 'right',
        title: 'Xưởng may',
        button: 'Đọc tiếp',
        link: 'collection',
        linkId: 9,
      },
      { type: 'text', title: '', body: 'Nghỉ lễ đến mùng 5.\nHẹn gặp lại!', link: 'none' },
    ])
    await user.click(screen.getByRole('button', { name: 'Về danh sách khối' }))
    expect(rows()).toEqual([
      expect.stringContaining('Xưởng may'),
      expect.stringContaining('Nghỉ lễ đến mùng 5.'),
    ])
  })

  it('puts an image where it was meant to go, even if that moves while it uploads', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const banners = ['Một', 'Hai', 'Ba'].map((title, index) => ({
      ...banner,
      id: index + 1,
      title,
    }))
    now = { ...settings, blocks: [block(1, 'banner', { banners })] }
    const uploads: Array<(done: unknown) => void> = []
    api.on['POST /v1/images'] = () => new Promise((done) => uploads.push(done))
    await openApp('/website')
    await openBlock(user, /^Banner/)
    await openBlock(user, /^Hai/)
    await upload(user)
    await openBlock(user, /^Một/)
    await upload(user)
    await user.click(screen.getByRole('button', { name: 'Xóa banner' }))
    await waitFor(() => expect(uploads).toHaveLength(2))
    screen.getByText('Đợi ảnh tải lên xong.')
    uploads[0](stored('for-two'))
    uploads[1](stored('for-one'))
    await waitFor(() => expect(screen.queryByText('Đợi ảnh tải lên xong.')).toBeNull())
    await save(user)
    await waitFor(() =>
      expect(saved().blocks[0].banners.map(({ title, imageId }) => [title, imageId])).toEqual([
        ['Hai', 'for-two'],
        ['Ba', 'old-image'],
      ]),
    )
  })

  it('takes ready colors, or mixes others from light grounds only', async () => {
    const user = userEvent.setup()
    await openApp('/website')
    await user.click(await screen.findByRole('tab', { name: 'Màu, font, logo' }))
    await user.click(screen.getByRole('radio', { name: 'Rêu' }))
    await user.click(screen.getByRole('radio', { name: /^Cổ điển/ }))
    await save(user)
    await screen.findByText(/^Đã lưu\. Khách thấy/)
    expect(saved()).toEqual({
      brandColor: '#3f4a2f',
      groundColor: '#f2f1e8',
      fonts: 'classic',
      seen: { brandColor: '#2b3a63', groundColor: '#f3f1ec', fonts: 'modern' },
    })

    await user.click(screen.getByRole('radio', { name: 'Tự chọn' }))
    const ground = screen.getByRole('textbox', { name: /Màu nền/ })
    await user.clear(ground)
    await user.type(ground, '#333333{Enter}')
    await screen.findByText('Chọn màu nền nhạt hơn để chữ trên nền dễ đọc.')
    await save(user)
    await screen.findByText(/^Màu này làm trang khó đọc/)
    await user.clear(ground)
    await user.type(ground, '#3f4a30ff{Enter}')
    await screen.findByText(/^Chọn màu chính khác màu nền rõ hơn/)
    expect(api.sent('PATCH')).toHaveLength(1)
  })

  it('is shown by the website itself, which says what was clicked', async () => {
    await openApp('/website')
    const frame = await screen.findByTitle<HTMLIFrameElement>('Trang chủ, xem trước')
    expect(frame.src).toBe('https://shop.example/xem-truoc')
    const website = frame.contentWindow as Window
    const heard = vi.spyOn(website, 'postMessage').mockImplementation(() => {})
    const shown = () => heard.mock.lastCall?.[0] as unknown as ToPreview
    const says = (data: FromPreview, origin = 'https://shop.example') => {
      act(() => {
        window.dispatchEvent(new MessageEvent('message', { data, origin, source: website }))
      })
    }
    says({ from: 'preview', type: 'ready' })
    await waitFor(() => expect(heard).toHaveBeenCalled())
    expect(heard.mock.lastCall?.[1]).toBe('https://shop.example')
    expect(shown().blocks).toMatchObject([
      { id: 1, banners: [{ title: 'Linen cho ngày nắng', imageId: 'old-image' }] },
      { id: 2, categoryIds: [] },
      { id: 3 },
    ])

    says({ from: 'preview', type: 'choose', block: 2 }, 'https://elsewhere.example')
    expect(screen.queryByRole('heading', { name: 'Sản phẩm' })).toBeNull()
    says({ from: 'preview', type: 'choose', block: 2 })
    screen.getByRole('heading', { name: 'Sản phẩm' })
    says({ from: 'preview', type: 'add', after: 1 })
    const dialog = await screen.findByRole('dialog', { name: 'Thêm khối' })
    await userEvent.click(within(dialog).getByRole('button', { name: /^Danh mục/ }))
    await waitFor(() =>
      expect(shown().blocks.map(({ type }) => type)).toEqual([
        'banner',
        'categories',
        'products',
        'promises',
      ]),
    )
    says({ from: 'preview', type: 'key', key: 'save' })
    await waitFor(() => expect(saved().blocks).toHaveLength(4))
  })

  it('keeps the changes when someone else saved first, until they are given up', async () => {
    const user = userEvent.setup()
    await openApp('/website')
    await user.click(await screen.findByRole('button', { name: 'Ẩn Cam kết' }))
    api.on['PATCH /v1/website-settings'] = () => {
      now = { ...settings, blocks: [block(8, 'collection')] }
      return problem(409, 'Người khác vừa sửa.', { seen: 'Người khác vừa sửa.' })
    }
    await save(user)
    await screen.findByRole('alertdialog', { name: 'Có người vừa lưu bản khác' })
    await user.click(screen.getByRole('button', { name: 'Sửa tiếp' }))
    screen.getByRole('button', { name: 'Hiện Cam kết' })
    await save(user)
    await user.click(await screen.findByRole('button', { name: 'Bỏ thay đổi, xem bản mới' }))
    await waitFor(() => expect(rows()).toEqual([expect.stringMatching(/^Bộ sưu tập nổi bật/)]))
    screen.getByText('Đã lưu')
  })

  it('is only shown to people who may not change it', async () => {
    api.signedIn = staff(8, 'Heidi', 'viewer')
    await openApp('/website')
    await screen.findByText('Chỉ xem, không sửa được')
    await userEvent.click(screen.getByRole('button', { name: /^Banner/ }))
    expect(screen.getByRole('textbox', { name: 'Tiêu đề' })).toHaveProperty('disabled', true)
    for (const name of ['Lưu', 'Thêm khối', 'Thêm banner', 'Xóa banner', 'Ẩn Banner']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    await userEvent.click(screen.getByRole('button', { name: 'Về danh sách khối' }))
    await userEvent.click(screen.getByRole('tab', { name: 'Màu, font, logo' }))
    await userEvent.click(screen.getByRole('radio', { name: 'Rêu' }))
    expect(screen.getByRole('radio', { name: 'Chàm' })).toHaveProperty('ariaChecked', 'true')
  })
})
