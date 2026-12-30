import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WebsiteSettings } from '../features/website/model'
import { button, choose, fakeApi, openApp, page, staff } from './app'
import { stored } from './media'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({ resizeImage: async (file: Blob) => file }))

const banner = {
  id: 4,
  visible: true,
  layout: 'split' as const,
  imageId: 'old-image',
  phoneImageId: null,
  title: 'Linen cho ngày nắng',
  body: '',
  button: '',
  link: 'category' as const,
  linkId: 2,
  linkTitle: 'Áo',
}
const settings: WebsiteSettings = {
  logoImageId: null,
  brandColor: '#2b3a63',
  groundColor: '#f3f1ec',
  fonts: 'modern',
  banners: [banner],
  webUrl: 'https://shop.example',
}

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  let now = settings
  api.on['GET /v1/website-settings'] = () => now
  api.on['PATCH /v1/website-settings'] = (body) => {
    const {
      seen: _seen,
      banners = now.banners,
      ...changes
    } = body as Partial<WebsiteSettings> & { seen: unknown }
    now = {
      ...now,
      ...changes,
      banners: banners.map((one, index) => ({ ...one, id: one.id || 10 + index, linkTitle: 'Áo' })),
    }
    return now
  }
})
const saved = () => api.sent('PATCH').at(-1) as WebsiteSettings

describe('The look of the website', () => {
  it('takes ready colors, or mixes others from light grounds only', async () => {
    const user = userEvent.setup()
    await openApp('/website')
    await user.click(await screen.findByRole('radio', { name: 'Rêu' }))
    await user.click(screen.getByRole('radio', { name: /^Cổ điển/ }))
    const save = screen.getByRole('button', { name: 'Lưu thay đổi' })
    await user.click(save)
    await screen.findByText(/^Đã lưu\. Khách thấy/)
    expect(saved()).toMatchObject({
      brandColor: '#3f4a2f',
      groundColor: '#f2f1e8',
      fonts: 'classic',
      seen: { brandColor: '#2b3a63', fonts: 'modern' },
    })
    // Someone else may be changing the banners meanwhile.
    expect(saved()).not.toHaveProperty('banners')

    await user.click(screen.getByRole('radio', { name: 'Tự chọn' }))
    const ground = screen.getByRole('textbox', { name: /Màu nền/ })
    await user.clear(ground)
    await user.type(ground, '#333333{Enter}')
    await user.click(save)
    await screen.findByText('Chọn màu nền nhạt hơn để chữ trên nền dễ đọc.')
    await user.clear(ground)
    await user.type(ground, '#3f4a30ff{Enter}')
    await screen.findByText(/^Chọn màu chính khác màu nền rõ hơn/)
    expect(api.sent('PATCH')).toHaveLength(1)
  })

  it('has banners, which need an image, a title and somewhere to lead', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    api.on['POST /v1/images'] = () => stored('new-image')
    api.on['GET /v1/collections'] = () =>
      page([{ id: 9, title: 'Đồ linen', handle: 'do-linen', productCount: 3, conditionCount: 0 }])
    await openApp('/website')
    await user.click(await button('Thêm banner'))
    await choose(user, screen.getByRole('combobox', { name: 'Bấm vào thì mở' }), 'Bộ sưu tập')
    const save = screen.getByRole('button', { name: 'Lưu thay đổi' })
    await user.click(save)
    await screen.findByText('Nhập tiêu đề của banner.')
    screen.getByText('Thêm ảnh cho banner.')
    screen.getByText('Chọn một mục trong danh sách.')

    const image = screen.getAllByRole('group', { name: 'Ảnh' })[0]
    const input = image.querySelector('input[type=file]')
    await user.upload(input as HTMLInputElement, new File(['x'], 'a.png', { type: 'image/png' }))
    await within(image).findByRole('button', { name: 'Đổi ảnh' })
    await user.type(screen.getByRole('textbox', { name: 'Tiêu đề' }), 'Mùa mới')
    await user.click(screen.getByRole('combobox', { name: 'Bộ sưu tập' }))
    await user.click(await screen.findByRole('option', { name: 'Đồ linen' }))
    await user.click(save)
    await waitFor(() => expect(api.sent('PATCH')).toHaveLength(1))
    const { id, linkTitle: _, ...old } = banner
    expect(saved().banners).toEqual([
      { id, ...old },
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
    api.on['GET /v1/website-settings'] = () => ({
      ...settings,
      banners: [{ ...banner, linkId: null, linkTitle: '' }],
    })
    await openApp('/website')
    await user.click(await screen.findByRole('radio', { name: 'Than' }))
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    // It opens by itself: the button to save is far below.
    await screen.findByText('Chọn một mục trong danh sách.')
    expect(document.activeElement?.textContent).toMatch(/^Linen cho ngày nắng.*Chưa đủ/)
    await user.click(screen.getByRole('button', { name: 'Xóa banner' }))
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    await waitFor(() => expect(saved().banners).toEqual([]))
  })

  it('puts an image where it was meant to go, even if that moves while it uploads', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const three = ['Một', 'Hai', 'Ba'].map((title, index) => ({ ...banner, id: index + 1, title }))
    api.on['GET /v1/website-settings'] = () => ({ ...settings, banners: three })
    const uploads: Array<(done: unknown) => void> = []
    api.on['POST /v1/images'] = () => new Promise((done) => uploads.push(done))
    await openApp('/website')
    const change = async (title: string) => {
      await user.click(await screen.findByRole('button', { name: new RegExp(`^${title}`) }))
      const input = screen.getAllByRole('group', { name: 'Ảnh' })[0].querySelector('input')
      await user.upload(input as HTMLInputElement, new File(['x'], 'a.png', { type: 'image/png' }))
    }
    await change('Hai')
    await change('Một')
    await user.click(screen.getByRole('button', { name: 'Xóa banner' }))
    await waitFor(() => expect(uploads).toHaveLength(2))
    uploads[0](stored('for-two'))
    uploads[1](stored('for-one'))
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Lưu thay đổi' })
    await waitFor(() => expect(save.disabled).toBe(false))
    await user.click(save)
    await waitFor(() =>
      expect(saved().banners.map(({ title, imageId }) => [title, imageId])).toEqual([
        ['Hai', 'for-two'],
        ['Ba', 'old-image'],
      ]),
    )
  })

  it('is only shown to people who may not change it', async () => {
    api.signedIn = staff(8, 'Heidi', 'viewer')
    await openApp('/website')
    await screen.findByText('Linen cho ngày nắng', { selector: 'button *' })
    await userEvent.click(screen.getByRole('button', { name: /^Linen cho ngày nắng/ }))
    expect(screen.getByRole('textbox', { name: 'Tiêu đề' }).closest('fieldset')).toHaveProperty(
      'disabled',
      true,
    )
    expect(screen.queryByRole('button', { name: 'Thêm banner' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull()
    expect(
      screen.getByRole<HTMLInputElement>('radio', { name: 'Rêu' }).closest('fieldset'),
    ).toHaveProperty('disabled', true)
  })
})
