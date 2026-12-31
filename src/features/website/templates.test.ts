import { describe, expect, it } from 'vitest'

import { languages } from '../../lib/text'
import type { Language } from '../../lib/text'
import { blanksOf, checkPage, toPreviewBlock } from './model'
import type { PageForm } from './model'
import { pageStarts, templateOf, templateTitle } from './templates'
import type { PageStart, ShopFacts } from './templates'

const facts: ShopFacts = {
  returnDays: 7,
  returnsOnline: true,
  deliveries: [
    { name: 'Giao thường', price: 30_000, freeFrom: 700_000, minDays: 3, maxDays: 5 },
    { name: 'Giao nhanh', price: 50_000, freeFrom: null, minDays: 1, maxDays: 1 },
    { name: 'Tại shop', price: 0, freeFrom: null, minDays: null, maxDays: null },
  ],
  paymentMethods: ['cod', 'bank_transfer'],
}
const much: ShopFacts = {
  returnDays: 365,
  returnsOnline: false,
  deliveries: Array.from({ length: 30 }, () => ({
    name: 'Giao hàng '.repeat(10),
    price: 999_999_999,
    freeFrom: 999_999_999,
    minDays: 100,
    maxDays: 365,
  })),
  paymentMethods: ['cod', 'bank_transfer', 'online'],
}
const nothing: ShopFacts = {
  returnDays: 0,
  returnsOnline: true,
  deliveries: [],
  paymentMethods: [],
}
const images = ['one', 'two']
const pageOf = (start: PageStart, about = facts, language: Language = 'vi'): PageForm => ({
  title: templateTitle(start, language) || 'Trang',
  handle: '',
  description: '',
  ...templateOf(start, { facts: about, images }, language),
})
const words = (page: PageForm) => page.blocks.map((block) => JSON.stringify(block)).join('\n')

describe('The templates of pages', () => {
  it.each(languages.flatMap((language) => pageStarts.map((start) => ({ start, language }))))(
    '$start in $language can be published, whatever the settings are',
    ({ start, language }) => {
      for (const about of [facts, much, nothing]) {
        const page = pageOf(start, about, language)
        expect(checkPage(page).map(({ field }) => field)).toEqual(
          start === 'article' ? ['html'] : [],
        )
        expect(page.blocks.map(toPreviewBlock)).toHaveLength(page.blocks.length)
        expect(words(page)).not.toMatch(/undefined|null ngày|\b0 (ngày|days)/)
      }
    },
  )

  it('say what the settings say', () => {
    const page = pageOf('questions')
    const answers = Object.fromEntries(
      page.blocks.flatMap(({ items }) => items.map(({ title, body }) => [title, body])),
    )
    expect(answers['Bao lâu thì nhận được hàng?']).toBe(
      'Giao thường: 3 – 5 ngày.\nGiao nhanh: 1 ngày.',
    )
    expect(answers['Phí giao hàng là bao nhiêu?']).toMatch(
      /^Giao thường: 30\.000\s₫, miễn phí cho đơn từ 700\.000\s₫\.\nGiao nhanh: 50\.000\s₫\.\nTại shop: miễn phí\.\n/,
    )
    expect(answers['Trả tiền bằng cách nào?']).toBe(
      'Tiền mặt khi nhận hàng.\nChuyển khoản, sau khi đặt hàng.',
    )
    expect(answers['Có đổi trả được không?']).toBe('Được, trong 7 ngày từ ngày nhận.')
    expect(words(pageOf('returns'))).toContain('trong 7 ngày từ ngày nhận')
    expect(words(pageOf('returns'))).toContain('/tra-cuu-don')
    // Customers who paid in advance get it back the same way.
    const paid = { ...facts, paymentMethods: ['online' as const], returnsOnline: false }
    expect(words(pageOf('returns', paid))).not.toMatch(/tiền mặt|tra-cuu-don/)
  })

  it('leave what they can’t know in brackets, in the order of the page', () => {
    expect(blanksOf(pageOf('questions')).map(({ text }) => text)).toEqual(['[số]'])
    expect(blanksOf(pageOf('questions', nothing)).map(({ text }) => text)).toEqual([
      '[Những cách trả tiền.]',
      '[Số ngày giao hàng.]',
      '[Phí giao hàng.]',
      '[Được hay không, và trong bao nhiêu ngày.]',
      '[số]',
    ])
    const sale = pageOf('sale')
    const [banner, , products, questions] = sale.blocks
    const blanks = blanksOf(sale)
    expect(blanks[0]).toEqual({
      block: banner.id,
      part: banner.banners[0].id,
      text: '[Tên đợt sale]',
    })
    expect(blanks.at(-1)).toMatchObject({ block: questions.id, part: questions.items[1].id })
    expect(blanks.find(({ block }) => block === products.id)?.text).toMatch(/chọn bộ sưu tập/)
    const hidden = { ...sale, blocks: sale.blocks.map((block) => ({ ...block, visible: false })) }
    expect(blanksOf(hidden)).toEqual([])
    // Also between tags, and not what only looks like one.
    const [article] = pageOf('article').blocks
    const html = '<p>[a <strong>b</strong>]</p><p>[c</p><p>d]</p><p>[]</p>'
    expect(blanksOf({ ...sale, title: '[Tên]', blocks: [{ ...article, html }] })).toEqual([
      { text: '[Tên]' },
      { block: article.id, text: '[a b]' },
    ])
  })

  it('start with the images of the home page, or without any', () => {
    const imagesIn = ({ blocks }: { blocks: PageForm['blocks'] }) =>
      blocks.flatMap(({ type, imageId, banners }) =>
        type === 'picture' ? [imageId] : banners.map((banner) => banner.imageId),
      )
    expect(imagesIn(pageOf('about'))).toEqual(['one', 'two'])
    expect(imagesIn(pageOf('sale'))).toEqual(['one'])
    expect(imagesIn(templateOf('about', { facts, images: ['one'] }))).toEqual(['one', null])
  })
})
