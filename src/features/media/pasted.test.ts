import { expect, it } from 'vitest'

import { tidy } from './pasted'

const line = (level: number, mark: string, text: string) =>
  `<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span><span style='mso-list:Ignore'>${mark}<span>&nbsp;&nbsp; </span></span></span><![endif]>${text}</p>`

it('keeps two levels of headings', () => {
  expect(tidy('<h1 class="a">1</h1><h2>2</h2><h5>5</h5>')).toBe(
    '<h2 class="a">1</h2><h2>2</h2><h3>5</h3>',
  )
})

it('leaves out the empty lines of Google Docs, not a new line in a paragraph', () => {
  expect(tidy('<p>a<br>b</p><br class="x" /><br><p>c</p>')).toBe('<p>a<br>b</p><p>c</p>')
})

it('leaves only paragraphs and lists in the cells of a table', () => {
  expect(
    tidy(
      '<table><tr><th><h4>Cỡ <em>áo</em></h4></th><td><table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table></td></tr></table><h4>Sau</h4>',
    ),
  ).toBe(
    '<table><tbody><tr><th><p><strong>Cỡ <em>áo</em></strong></p></th><td><p>a b</p><p>c</p></td></tr></tbody></table><h3>Sau</h3>',
  )
})

it('makes lists of the ones from Word', () => {
  const { body } = new DOMParser().parseFromString(
    tidy(
      `<p class=MsoNormal>Giặt</p>${line(1, '·', 'tay')}${line(2, 'o', 'lạnh')}${line(2, 'o', 'nhẹ')}${line(1, '·', 'máy')}<p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoNormal>Phơi</p>${line(1, '1.', 'treo')}${line(1, '2.', 'ủi')}${line(1, '·', 'xong')}`,
    ),
    'text/html',
  )
  const outline = (element: Element): string =>
    [...element.children]
      .map((child) =>
        child.matches('p') ? child.textContent.trim() : `${child.localName}(${outline(child)})`,
      )
      .join(' ')
  expect(outline(body)).toBe(
    'Giặt ul(li(tay ul(li(lạnh) li(nhẹ))) li(máy)) Phơi ol(li(treo) li(ủi)) ul(li(xong))',
  )
})
