import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { button, fakeApi, openApp, page, problem, staff } from './app'
import { bag } from './catalog'
import { fakeLibrary, image } from './media'

// jsdom can't decode or draw images.
vi.mock('../lib/resize-image', () => ({
  resizeImage: async (file: File) => {
    if (file.name === 'slow.png') await new Promise((done) => setTimeout(done, 100))
    return file
  },
}))

let api: ReturnType<typeof fakeApi>
let library: ReturnType<typeof fakeLibrary>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  library = fakeLibrary(api, {
    images: [
      image('a', { name: 'Áo', uses: 1, folderId: 1 }),
      image('b', { name: 'Balo' }),
      image('c', { name: 'Cốc' }),
    ],
    folders: [
      { id: 1, parentId: null, name: 'Mùa hè' },
      { id: 2, parentId: 1, name: 'Tháng 6' },
    ],
  })
  library.usedBy.a = [{ kind: 'product', id: 1, title: 'Áo thun' }]
})

const files = async (...names: Array<string>) =>
  waitFor(() =>
    expect(screen.queryAllByRole('option').map((one) => one.getAttribute('aria-label'))).toEqual(
      names,
    ),
  )
const file = (name: string) => screen.findByRole('option', { name })
const place = (name: RegExp) => screen.findByRole('treeitem', { name })
const upload = (user: ReturnType<typeof userEvent.setup>, ...names: Array<string>) =>
  user.upload(
    document.querySelector<HTMLInputElement>('input[type=file]')!,
    names.map((name) => new File([name], name, { type: 'image/png' })),
  )

// The address of the page only takes real ones.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`

describe('the media library', () => {
  it('selects as on a desktop, and moves what is selected to a folder', async () => {
    const user = userEvent.setup()
    await openApp('/media')
    await user.click(await file('Balo'))
    await user.keyboard('{Shift>}')
    await user.click(await file('Cốc'))
    await user.keyboard('{/Shift}')
    await screen.findAllByText('Đã chọn 2 ảnh')
    await user.click(await button('Chuyển thư mục'))
    const dialog = await screen.findByRole('dialog', { name: 'Chuyển 2 ảnh vào thư mục' })
    await user.click(within(dialog).getByRole('treeitem', { name: 'Tháng 6' }))
    await user.click(within(dialog).getByRole('button', { name: 'Chuyển' }))
    await screen.findByText('Đã chuyển 2 ảnh.')
    expect(api.sent('POST', '/v1/images/move')).toEqual([{ ids: ['b', 'c'], folderId: 2 }])
    await user.click(await place(/^Tháng 6/))
    await files('Balo', 'Cốc')
  })

  it('goes on with the keyboard: arrows, renaming, deleting', async () => {
    const user = userEvent.setup()
    await openApp('/media')
    await user.click(await file('Balo'))
    await user.keyboard('{F2}')
    const name = await screen.findByRole('dialog', { name: 'Đổi tên ảnh' })
    await user.clear(within(name).getByRole('textbox'))
    await user.type(within(name).getByRole('textbox'), 'Balo da{Enter}')
    await files('Áo', 'Balo da', 'Cốc')

    await user.click(await file('Balo da'))
    await user.keyboard('{Shift>}{End}{/Shift}{Delete}')
    const sure = await screen.findByRole('alertdialog', { name: 'Xóa 2 ảnh?' })
    await user.click(within(sure).getByRole('button', { name: 'Xóa 2 ảnh' }))
    await screen.findByText('Đã xóa 2 ảnh.')
    await files('Áo')
    expect(library.images.map(({ id }) => id)).toEqual(['a'])
  })

  it("doesn't delete what is in use, and says where that is", async () => {
    const user = userEvent.setup()
    await openApp('/media')
    await user.click(await file('Áo'))
    await screen.findByRole('link', { name: 'Áo thun' })
    await user.keyboard('{Delete}')
    const dialog = await screen.findByRole('dialog', { name: 'Ảnh này đang được dùng' })
    expect(
      (await within(dialog).findByRole('link', { name: 'Áo thun' })).getAttribute('href'),
    ).toBe('/products/1')
    await user.click(within(dialog).getByRole('button', { name: 'Đóng' }))

    // Of several, the others go.
    await user.keyboard('{Control>}a{/Control}{Delete}')
    const sure = await screen.findByRole('alertdialog', { name: 'Xóa 2 ảnh?' })
    await user.click(within(sure).getByRole('button', { name: 'Xóa 2 ảnh' }))
    await files('Áo')
  })

  it('selects images that were never on screen', async () => {
    const user = userEvent.setup()
    library.images = Array.from({ length: 250 }, (_, index) => image(`n${index}`))
    await openApp('/media')
    await user.click(await file('n0'))
    await user.keyboard('{Control>}a{/Control}')
    await screen.findAllByText('Đã chọn 250 ảnh')
    await user.keyboard('{Delete}')
    await user.click(await button('Xóa 250 ảnh'))
    await screen.findByText('Đã xóa 250 ảnh.')
    expect(library.images).toEqual([])
  })

  it('uploads into the open folder, and tries again what failed', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 }) // ui-sdk's file input takes none
    const accept = api.on['POST /v1/images']
    api.on['POST /v1/images'] = (body, query) =>
      query.get('name') === 'hai' ? problem(502, 'Nơi lưu ảnh không trả lời.') : accept(body, query)
    await openApp('/media?place=2')
    await screen.findByText('Thư mục này chưa có ảnh')
    await upload(user, 'mot.png', 'hai.png')
    await screen.findByText('Nơi lưu ảnh không trả lời.')
    await files('mot')
    api.on['POST /v1/images'] = accept
    await user.click(await button('Thử lại'))
    await screen.findByText('Đã tải lên 2 ảnh')
    await files('hai', 'mot')
    expect(library.images[0].folderId).toBe(2)
  })

  it('keeps an upload whose folder was deleted meanwhile, and leaves that folder', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const accept = api.on['POST /v1/images']
    api.on['POST /v1/images'] = (body, query) =>
      query.get('folderId') ? problem(409, 'Thư mục này không còn nữa.') : accept(body, query)
    await openApp('/media?place=2')
    await screen.findByText('Thư mục này chưa có ảnh')
    library.folders = library.folders.slice(0, 1)
    await upload(user, 'mot.png')
    await screen.findByText('Thư mục này vừa bị xóa.')
    await files('mot', 'Áo', 'Balo', 'Cốc')
    expect(window.location.search).toBe('')
  })

  it('searches, and shows one large with a link to it', async () => {
    const user = userEvent.setup()
    library.images = library.images.map((one, index) => ({ ...one, id: id(index) }))
    const { router } = await openApp('/media')
    await user.type(await screen.findByRole('searchbox'), 'bal')
    await files('Balo')
    await user.clear(screen.getByRole('searchbox'))
    await files('Áo', 'Balo', 'Cốc')
    await user.dblClick(await file('Áo'))
    await screen.findByRole('dialog', { name: 'Áo' })
    await user.keyboard('{ArrowRight}')
    await screen.findByRole('dialog', { name: 'Balo' })
    expect(router.state.location.search).toMatchObject({ image: id(1) })
    router.history.back()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('leaves an image that someone else deleted', async () => {
    await openApp(`/media?image=${id(0)}`)
    await screen.findByText('Ảnh này vừa bị xóa.')
    await files('Áo', 'Balo', 'Cốc')
    expect(window.location.search).toBe('')
  })

  it('lets people look who may not change it', async () => {
    const user = userEvent.setup()
    api.signedIn = staff(8, 'Heidi', 'viewer')
    await openApp('/media')
    await user.click(await file('Balo'))
    await screen.findAllByRole('button', { name: 'Tải xuống' })
    await user.keyboard('{Delete}{F2}')
    expect(screen.queryByRole('dialog')).toBeNull()
    for (const name of ['Tải ảnh lên', 'Thư mục mới', 'Thay ảnh', 'Xóa ảnh'])
      expect(screen.queryByRole('button', { name })).toBeNull()
  })
})

describe('choosing from the library', () => {
  it('adds images to a product, also one that is uploaded there', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    api.on['GET /v1/categories'] = () => page([])
    api.on['GET /v1/products/1'] = () => bag
    api.on['PATCH /v1/products/1'] = (body) => ({ ...bag, ...(body as object) })
    await openApp('/products/1')
    await user.click(await button('Chọn từ thư viện'))
    const dialog = await screen.findByRole('dialog', { name: 'Chọn ảnh cho sản phẩm' })
    await user.click(await within(dialog).findByRole('option', { name: 'Cốc' }))
    await user.upload(
      dialog.querySelector<HTMLInputElement>('input[type=file]')!,
      new File(['x'], 'moi.png', { type: 'image/png' }),
    )
    await within(dialog).findByText('Đã chọn 2 ảnh')
    await user.click(within(dialog).getByRole('button', { name: 'Thêm ảnh đã chọn' }))
    await user.click(await button('Lưu thay đổi'))
    await waitFor(() =>
      expect(api.sent('PATCH', '/v1/products/1')).toEqual([
        expect.objectContaining({
          images: [...bag.images, { id: 'c', alt: '' }, { id: 'new-4', alt: '' }],
        }),
      ]),
    )
  })

  it('puts images into the description of a product, also pasted files', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    library.images = [image(id(1), { name: 'Bảng size' }), ...library.images]
    api.on['POST /v1/images'] = (_body, query) => {
      const name = query.get('name')!
      const added = image(id(name === 'slow' ? 2 : 3), { name })
      library.images = [added, ...library.images]
      return { ...added, existing: false }
    }
    api.on['GET /v1/categories'] = () => page([])
    api.on['GET /v1/products/1'] = () => bag
    api.on['PATCH /v1/products/1'] = (body) => ({ ...bag, ...(body as object) })
    await openApp('/products/1')
    const shown = (n: number) => `<figure><img src="/images/${id(n)}" alt=""></figure>`

    await user.click(await button('Chèn ảnh'))
    const dialog = await screen.findByRole('dialog', { name: 'Chèn ảnh từ thư viện' })
    await user.click(await within(dialog).findByRole('option', { name: 'Bảng size' }))
    await user.click(within(dialog).getByRole('button', { name: 'Thêm ảnh đã chọn' }))
    // The new image is selected, with its caption below it and its tools over it.
    await user.type(await screen.findByRole('textbox', { name: 'Chú thích ảnh' }), 'Rộng áo')
    await user.keyboard('{Home}Đo ')
    const tools = screen.getByRole('toolbar', { name: 'Chỉnh ảnh' })
    await user.click(within(tools).getByRole('button', { name: 'Căn trái' }))
    await user.click(within(tools).getByRole('button', { name: 'Mô tả ảnh' }))
    await user.type(await screen.findByLabelText('Mô tả ảnh', { selector: 'input' }), 'Bảng{Enter}')
    await user.click(await button('Lưu thay đổi'))
    await waitFor(() =>
      expect(api.sent('PATCH', '/v1/products/1')).toEqual([
        expect.objectContaining({
          // An image as wide as the text gets smaller, to stand on one side.
          description: `<figure data-align="left" data-width="50"><img src="/images/${id(1)}" alt="Bảng"><figcaption>Đo Rộng áo</figcaption></figure><p>Made of <strong>canvas</strong>.</p>`,
        }),
      ]),
    )

    const files = ['slow.png', 'fast.png'].map(
      (name) => new File([name], name, { type: 'image/png' }),
    )
    fireEvent.paste(await screen.findByRole('textbox', { name: 'Mô tả' }), {
      clipboardData: { files, getData: () => '' },
    })
    await screen.findByText('Đã chọn 2 ảnh')
    await user.click(await button('Thêm ảnh đã chọn'))
    await user.click(await button('Lưu thay đổi'))
    await waitFor(() => expect(api.sent('PATCH', '/v1/products/1')).toHaveLength(2))
    // In the order of the files, not of their arrival.
    expect(api.sent('PATCH', '/v1/products/1').at(-1)).toMatchObject({
      description: expect.stringContaining(`${shown(2)}${shown(3)}`),
    })
  })

  it('gives the website one logo', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/website-settings'] = () => ({})
    await openApp('/website')
    await user.click(await screen.findByRole('tab', { name: 'Màu, font, logo' }))
    await user.click(await button('Chọn từ thư viện'))
    const dialog = await screen.findByRole('dialog', { name: 'Chọn ảnh' })
    await user.click(await within(dialog).findByRole('option', { name: 'Balo' }))
    await user.click(within(dialog).getByRole('option', { name: 'Cốc' }))
    await within(dialog).findByText('Đã chọn 1 ảnh')
    await user.click(within(dialog).getByRole('button', { name: 'Dùng ảnh này' }))
    await user.click(await button('Đăng'))
    await waitFor(() => expect(api.sent('PATCH')).toMatchObject([{ logoImageId: 'c' }]))
  })
})
