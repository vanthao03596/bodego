import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, expect, it } from 'vitest'

import type { ProductTranslation, Word } from '../features/translations/api'
import { choose, fakeApi, openApp, page, staff } from './app'

const word = (kind: Word['kind'], name: string, more: Partial<Word> = {}): Word => ({
  id: `${kind} ${name}`,
  kind,
  name,
  of: '',
  text: '',
  same: false,
  suggested: '',
  ...more,
})

let api: ReturnType<typeof fakeApi>
let words: Array<Word>
let asked: URLSearchParams
const box = (name: string) => screen.findByRole('textbox', { name })

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  words = [
    word('option', 'Màu', { text: 'Color' }),
    word('option', 'Đen', { of: 'Màu', suggested: 'Black' }),
    word('option', 'Đỏ đô', { of: 'Màu' }),
    word('option', 'XL', { of: 'Size', same: true }),
  ]
  api.on['GET /v1/translations'] = () => [
    { kind: 'product', count: 1 },
    { kind: 'option', count: 2 },
    { kind: 'spec', count: 0 },
  ]
  api.on['GET /v1/translations/words'] = (_, query) => {
    asked = query
    return page(words)
  }
  api.on['PUT /v1/translations/words'] = () => undefined
})

it('has room for the paragraphs of a text', async () => {
  words = [word('banner', 'Chào bạn.\n\nShop mở cửa từ 8 giờ.'), word('banner', 'Xưởng may')]
  await openApp('/translations?kind=banner')
  expect((await box('Chào bạn. Shop mở cửa từ 8 giờ.')).tagName).toBe('TEXTAREA')
  expect((await box('Xưởng may')).tagName).toBe('INPUT')
})

it('translates names, with the common ones filled in', async () => {
  const user = userEvent.setup()
  await openApp('/translations?kind=option')
  const tabs = await screen.findByRole('navigation', { name: 'Cần dịch gì' })
  expect(await within(tabs).findByRole('link', { name: /^Phân loại ?2$/ })).toBeTruthy()
  // Nothing is left of these.
  expect(within(tabs).getByRole('link', { name: 'Thông số' })).toBeTruthy()

  expect(await box('XL (Size)')).toHaveProperty('placeholder', 'Không cần dịch')
  const save = screen.getByRole('button', { name: 'Lưu thay đổi' })
  expect(save).toHaveProperty('disabled', true)
  await user.click(screen.getByRole('button', { name: 'Điền sẵn 1 tên thông dụng' }))
  expect(await box('Đen (Màu)')).toHaveProperty('value', 'Black')
  await user.type(await box('Đỏ đô (Màu)'), ' Burgundy ')
  words = words.map((one) => (one.name === 'Đen' ? { ...one, text: 'Black' } : one))
  await user.click(save)
  await screen.findByText('Đã lưu 2 bản dịch.')
  expect(api.sent('PUT', '/v1/translations/words')).toEqual([
    {
      language: 'en',
      words: [
        { kind: 'option', name: 'Đen', text: 'Black' },
        { kind: 'option', name: 'Đỏ đô', text: 'Burgundy' },
      ],
    },
  ])
  expect(save).toHaveProperty('disabled', true)

  await choose(user, screen.getByRole('combobox', { name: 'Trạng thái' }), 'Chưa dịch xong')
  await waitFor(() => expect(asked.get('todo')).toBe('true'))
  expect(asked.get('kind')).toBe('option')
  expect(asked.get('language')).toBe('en')
})

it('translates a product beside the original', async () => {
  const user = userEvent.setup()
  let tee: ProductTranslation = {
    id: 1,
    title: 'Áo lụa cổ tròn',
    description: '<p>Mềm và <strong>mát</strong></p>',
    translatedTitle: 'Silk shirt',
    translatedDescription: '',
    titleOutdated: true,
    descriptionOutdated: false,
    words,
  }
  api.on['GET /v1/translations/products'] = () =>
    page([
      {
        id: 1,
        title: tee.title,
        imageId: null,
        translatedTitle: tee.translatedTitle,
        state: 'missing',
      },
    ])
  api.on['GET /v1/products/1/translations/en'] = () => tee
  api.on['PATCH /v1/products/1/translations/en'] = (body) => {
    const { translatedTitle = tee.translatedTitle, translatedDescription = '' } =
      body as Partial<ProductTranslation>
    tee = { ...tee, translatedTitle, translatedDescription, titleOutdated: false }
    return tee
  }
  await openApp('/translations')
  expect(await screen.findByText('Chưa dịch xong', { selector: 'td *' })).toBeTruthy()
  await user.click(await screen.findByRole('link', { name: 'Áo lụa cổ tròn' }))

  // The original is another one now, and the translation still fits.
  await user.click(await screen.findByRole('button', { name: 'Bản dịch vẫn đúng' }))
  await waitFor(() => expect(screen.queryByText('Tên gốc đã đổi sau khi dịch.')).toBeNull())

  // Sizes would only make the list longer.
  expect(screen.queryByRole('textbox', { name: 'XL (Size)' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Chép mô tả gốc sang để dịch' }))
  await user.clear(await box('Tên tiếng Anh'))
  await user.type(await box('Tên tiếng Anh'), 'Silk crew-neck shirt')
  await user.type(await box('Đỏ đô (Màu)'), 'Burgundy')
  await user.click(screen.getByRole('button', { name: 'Lưu bản dịch' }))
  await waitFor(() => expect(api.sent('PATCH', '/v1/products/1/translations/en')).toHaveLength(2))
  expect(api.sent('PATCH', '/v1/products/1/translations/en')).toEqual([
    { translatedTitle: 'Silk shirt' },
    {
      translatedTitle: 'Silk crew-neck shirt',
      translatedDescription: '<p>Mềm và <strong>mát</strong></p>',
      words: [{ kind: 'option', name: 'Đỏ đô', text: 'Burgundy' }],
      seen: { translatedTitle: 'Silk shirt', translatedDescription: '' },
    },
  ])
})

it('only shows the translations to someone who may not edit', async () => {
  api.signedIn = staff(8, 'Hal', ['products.view', 'products.edit'])
  words = [word('delivery', 'Giao nhanh')]
  await openApp('/translations?kind=delivery')
  // Ways to deliver are settings.
  expect(await box('Giao nhanh')).toHaveProperty('disabled', true)
  expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull()
})
