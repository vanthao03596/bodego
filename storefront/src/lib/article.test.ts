import { afterEach, describe, expect, it } from 'vitest'

import { overwriteGetLocale } from '../paraglide/runtime'
import type { Locale } from '../paraglide/runtime'
import { articleHtml, textHtml } from './article'
import { imageOf } from './images'
import { setShopLanguage } from './language'

const read = (page: Locale) => {
  overwriteGetLocale(() => page)
  setShopLanguage('vi')
}
afterEach(() => read('vi'))

const site = 'https://shop.vn'
const image = { id: '6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11', width: 800, height: 600 }
const { srcSet, sizes } = imageOf(image.id, 'text')
const files = `srcset="${srcSet}" sizes="${sizes}"`
const show = (html: string, first = false, images = [image]) =>
  articleHtml({ html, images }, { site, first })

describe('The images of an article', () => {
  const picture = `<figure><img src="/images/${image.id}" alt="Xưởng"/></figure>`
  it('say how large they are, and wait until someone comes near', () => {
    expect(show(picture)).toBe(
      `<figure><img src="/images/${image.id}" ${files} width="800" height="600" decoding="async" loading="lazy" alt="Xưởng"/></figure>`,
    )
    // It's on the screen from the start.
    expect(show(picture, true)).not.toContain('lazy')
    expect(show(`<p>${'a'.repeat(700)}</p>${picture}`, true)).toContain('lazy')
    // As staff write it.
    expect(show(picture, true, [])).toBe(picture)
  })
})

it('lets the browser choose the file of an image in the description of a product', () => {
  const tag = `<img loading="lazy" width="800" height="600" src="/images/${image.id}"`
  expect(textHtml(`<p>A</p>${tag} alt="Xưởng"/>`, site)).toBe(
    `<p>A</p>${tag} ${files} alt="Xưởng"/>`,
  )
  // Without its size, it would be shown as large as the file.
  const unknown = `<img loading="lazy" src="/images/${image.id}" alt="width=&#34;"/>`
  expect(textHtml(unknown, site)).toBe(unknown)
})

describe('The links of an article', () => {
  const link = (href: string) => `<a href="${href}" rel="nofollow">x</a>`
  it('lead to the pages of this website in the language of the reader', () => {
    read('en')
    expect(show(link('https://shop.vn/trang/chon-co?a=1&amp;b=2#ngang'))).toBe(
      '<a href="/en/pages/chon-co?a=1&amp;b=2#ngang">x</a>',
    )
    expect(show(link('/trang/chon-co'))).toBe('<a href="/en/pages/chon-co">x</a>')
    expect(show(link('https://shop.vn/'))).toBe('<a href="/en">x</a>')
    expect(show(link('https://shop.vn/en/san-pham?sap=moi'))).toBe(
      '<a href="/en/products?sort=newest">x</a>',
    )
  })
  it('stay as they are if they lead elsewhere', () => {
    for (const href of [
      'https://khac.vn/trang/a',
      '//khac.vn/trang/a',
      'http://shop.vn/trang/a',
      'https://shop.vn/images/1',
      'mailto:a@shop.vn',
      'tel:0901234567',
    ]) {
      expect(show(link(href))).toBe(link(href))
    }
  })
})

it('lets a wide table move sideways', () => {
  expect(show('<p>A</p><table><tbody></tbody></table>')).toBe(
    '<p>A</p><div class="table-box"><table><tbody></tbody></table></div>',
  )
})
