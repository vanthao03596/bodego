import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { ArticleTranslation } from '../features/translations/api'
import type { OwnPage } from '../features/website/model'
import { button, fakeApi, openApp, page, staff } from './app'
import { block } from './website'

let api: ReturnType<typeof fakeApi>
let sizes: OwnPage
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  sizes = {
    id: 1,
    title: 'Chọn cỡ',
    handle: 'chon-co',
    address: 'chon-co',
    description: '',
    showTitle: true,
    inFooter: true,
    policy: '',
    visible: true,
    publishedAt: '2026-12-01T00:00:00Z',
    draft: null,
    schedule: null,
    webUrl: 'https://shop.example',
    // The way the API writes it.
    blocks: [
      block(1, 'article', {
        html: '<p>Xem <a href="https://shop.example/a" rel="nofollow">bảng cỡ</a></p><hr/>',
      }),
      block(2, 'text', { title: 'Xưởng' }),
    ],
  }
  api.on['GET /v1/website-pages'] = () => page([])
  api.on['GET /v1/website-versions/0'] = () => ({
    logoImageId: null,
    brandColor: '#2b3a63',
    groundColor: '#f3f1ec',
    fonts: 'modern',
    blocks: [],
  })
  api.on['GET /v1/website-pages/1'] = () => sizes
  api.on['PATCH /v1/website-pages/1'] = (body) => ({ ...sizes, ...(body as Partial<OwnPage>) })
})
const text = () => screen.findByRole('textbox', { name: 'Bài viết' })
const paste = async (html: string) =>
  fireEvent.paste(await text(), {
    clipboardData: { files: [], getData: (type: string) => (type === 'text/html' ? html : '') },
  })
const putCursor = async (node: Node, offset: number) => {
  ;(await text()).focus()
  document.getSelection()!.collapse(node, offset)
  fireEvent(document, new Event('selectionchange'))
}
const open = async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  await openApp('/website/pages/1')
  await user.click(await screen.findByText('Xem bảng cỡ'))
  await text()
  return user
}

describe('An article in the page editor', () => {
  it('takes the place of the list, and saves what someone writes', async () => {
    const user = await open()
    expect(screen.queryByText('Xưởng')).not.toBeNull()
    await paste('<h1>Đo &amp; chọn</h1><h5>Nhỏ</h5><p>Dùng thước</p>')
    await user.click(await button('Đăng'))
    await waitFor(() => expect(api.sent('PATCH')).toHaveLength(1))
    const [{ blocks }] = api.sent('PATCH') as [{ blocks: OwnPage['blocks'] }]
    // The title of the page is the only one of its size.
    expect(blocks[0].html).toContain('<h2>Đo &amp; chọn</h2><h3>Nhỏ</h3><p>Dùng thước')
  })

  it('has tables, with rows and columns to add and delete', async () => {
    const user = await open()
    await paste('<table><tr><td>S</td><td>84</td></tr></table>')
    const cells = async () =>
      [...(await text()).querySelectorAll('tr')].map((row) =>
        [...row.cells].map((cell) => cell.textContent).join('|'),
      )
    const choose = async (name: string) => {
      await putCursor((await text()).querySelector('tr:last-child > :last-child > p')!, 0)
      await user.click(await button('Sửa bảng'))
      await user.click(await screen.findByRole('menuitem', { name }))
    }
    await choose('Thêm hàng phía dưới')
    expect(await cells()).toEqual(['S|84', '|'])
    await choose('Thêm cột bên trái')
    expect(await cells()).toEqual(['S||84', '||'])
    await choose('Xóa cột')
    expect(await cells()).toEqual(['S|', '|'])
    await putCursor((await text()).querySelector('td > p')!.firstChild!, 1)
    await user.click(await button('Sửa bảng'))
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Hàng đầu là tiêu đề' }))
    await user.keyboard('{Escape}')
    await user.click(await button('Đăng'))
    await waitFor(() => expect(api.sent('PATCH')).toHaveLength(1))
    const [{ blocks }] = api.sent('PATCH') as [{ blocks: OwnPage['blocks'] }]
    expect(blocks[0].html).toContain(
      '<table><tbody><tr><th><p>S</p></th><th><p></p></th></tr><tr><td><p></p></td><td><p></p></td></tr></tbody></table>',
    )
    await choose('Xóa bảng')
    expect(await cells()).toEqual([])
    expect(await button('Chèn bảng')).toBeTruthy()
  })

  it('can be written in above a table that it begins with', async () => {
    sizes.blocks[0].html = '<table><tbody><tr><td><p>Cỡ S</p></td></tr></tbody></table>'
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    await openApp('/website/pages/1')
    await user.click(await screen.findByText('Cỡ S'))
    await putCursor((await text()).querySelector('td > p')!.firstChild!, 0)
    fireEvent.keyDown(await text(), { key: 'Enter' })
    const [first, second] = (await text()).children
    expect([first.localName, second.className]).toEqual(['p', 'table-box'])
  })

  it('leaves undoing to the page, which then has nothing to save', async () => {
    const user = await open()
    const before = (await text()).innerHTML
    await paste('<p>Thêm một câu.</p>')
    expect((await text()).textContent).toContain('Thêm một câu.')
    fireEvent.keyDown(await text(), { key: 'z', ctrlKey: true })
    await waitFor(async () => expect((await text()).innerHTML).toBe(before))
    expect(await button('Lưu nháp')).toHaveProperty('disabled', true)
    await user.click(await button('Làm lại'))
    expect((await text()).textContent).toContain('Thêm một câu.')
  })

  it('has to say something before customers see it', async () => {
    sizes.blocks = [block(1, 'article'), block(2, 'text', { title: 'Xưởng' })]
    const user = userEvent.setup()
    await openApp('/website/pages/1')
    await user.click(await screen.findByText('Xưởng'))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Tiêu đề' }), {
      target: { value: 'Xưởng may' },
    })
    await user.click(await button('Đăng'))
    await screen.findByText('Viết nội dung cho bài viết.')
    expect((await text()).getAttribute('aria-invalid')).toBe('true')
    expect(api.sent('PATCH')).toEqual([])
  })

  it('shows where a link leads, to change it or take it away', async () => {
    const user = await open()
    const link = (await text()).querySelector('a')!
    await putCursor(link.firstChild!, 2)
    await waitFor(async () =>
      expect((await button('Liên kết')).getAttribute('aria-pressed')).toBe('true'),
    )
    await user.click(await button('Liên kết'))
    const address = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Địa chỉ web' })
    expect(address.value).toBe('https://shop.example/a')
    await user.clear(address)
    await user.type(address, 'shop.example/b{Enter}')
    expect((await text()).querySelector('a')?.getAttribute('href')).toBe('https://shop.example/b')
    expect((await text()).textContent).toBe('Xem bảng cỡ')
    await user.click(await button('Liên kết'))
    await user.click(await button('Bỏ liên kết'))
    expect((await text()).querySelector('a')).toBeNull()
  })
})

it('translates an article beside the original', async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  let article: ArticleTranslation = {
    id: 5,
    pageId: null,
    pageTitle: '',
    title: 'Đo ba số',
    html: '<h2>Đo ba số</h2>',
    translatedHtml: '',
    htmlOutdated: false,
  }
  const row = { id: 5, pageTitle: '', title: 'Đo ba số', state: 'missing' }
  api.on['GET /v1/translations'] = () => [{ kind: 'article', count: 1 }]
  api.on['GET /v1/translations/articles'] = () => page([row])
  api.on['GET /v1/website-articles/5/translations/en'] = () => article
  api.on['PATCH /v1/website-articles/5/translations/en'] = (body) => {
    article = { ...article, ...(body as Partial<ArticleTranslation>), htmlOutdated: false }
    return article
  }
  await openApp('/translations?kind=article')
  const list = await screen.findByRole('row', { name: /Đo ba số/ })
  await user.click(within(list).getByRole('link', { name: 'Trang chủ' }))
  await user.click(await button('Chép bài gốc sang để dịch'))
  await user.click(await button('Lưu bản dịch'))
  await screen.findByText('Đã lưu bản dịch của Trang chủ.')
  expect(api.sent('PATCH')).toEqual([
    { translatedHtml: '<h2>Đo ba số</h2>', seen: { translatedHtml: '' } },
  ])
  expect(screen.getByRole('link', { name: 'Sửa bản gốc' }).getAttribute('href')).toBe('/website')
})
