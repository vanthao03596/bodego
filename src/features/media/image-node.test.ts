import { NodeSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'

import { hasOtherImages, ImageNode, insertImages } from './image-node'
import { writeBelow } from './image-view'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const tag = (n: number) => `<img src="/images/${id(n)}" alt="">`
const figure = (n: number) => `<figure>${tag(n)}</figure>`
const editorOf = (content: string) =>
  new Editor({ extensions: [StarterKit, ImageNode], content, element: null })

it.each([
  [
    'above a text, with the cursor at its start',
    '<p>Vải mềm</p>',
    1,
    `${figure(1)}${figure(2)}<p>|Vải mềm</p>`,
  ],
  [
    'below it, with the cursor inside',
    '<p>Vải mềm</p><p>Bền</p>',
    4,
    `<p>Vải mềm</p>${figure(1)}${figure(2)}<p>|Bền</p>`,
  ],
  [
    'in the place of an empty one',
    '<p>Vải</p><p></p><p>Bền</p>',
    6,
    `<p>Vải</p>${figure(1)}${figure(2)}<p>|Bền</p>`,
  ],
  [
    'below what is selected, which stays',
    '<p>Vải mềm</p>',
    { from: 2, to: 5 },
    `<p>Vải mềm</p>${figure(1)}${figure(2)}<p>|</p>`,
  ],
  [
    'inside a point of a list',
    '<ul><li><p>Mềm</p></li><li><p>Bền</p></li></ul>',
    4,
    `<ul><li><p>Mềm</p>${figure(1)}${figure(2)}<p>|</p></li><li><p>Bền</p></li></ul>`,
  ],
  [
    'above another image',
    `<p>Mềm</p>${figure(3)}`,
    2,
    `<p>Mềm</p>${figure(1)}${figure(2)}<p>|</p>${figure(3)}`,
  ],
])('inserts images %s, to go on writing below', (_where, html, selection, result) => {
  const editor = editorOf(html)
  editor.commands.setTextSelection(selection)
  insertImages(editor, [id(1), id(2)])
  const selected = editor.state.selection as NodeSelection
  expect(selected.node.attrs.id).toBe(id(2))
  writeBelow(editor, selected.from)
  editor.commands.insertContent('|')
  expect(editor.getHTML()).toBe(result)
})

it.each([
  [
    'an image without a figure, also with the shop’s own address',
    `<p>A</p><img src="${location.origin}/images/${id(1)}?size=preview" id="b" width="25"><p>B</p>`,
    `<p>A</p>${figure(1)}<p>B</p>`,
  ],
  [
    'its caption and place',
    `<figure data-align="left" data-width="50"><img src="/images/${id(1)}" alt="Áo"><figcaption>Mặt <b>trước</b>\n &lt;3</figcaption></figure><p></p>`,
    `<figure data-align="left" data-width="50"><img src="/images/${id(1)}" alt="Áo"><figcaption>Mặt trước &lt;3</figcaption></figure><p></p>`,
  ],
  [
    'only the places there are',
    `<figure data-align="top" data-width="33">${tag(1)}<figcaption> </figcaption></figure><p></p>`,
    `${figure(1)}<p></p>`,
  ],
  [
    'none from elsewhere',
    `<img src="https://example.com/a.png"><img src="/v1/me"><figure><img src="a.png"><figcaption>Áo</figcaption></figure>`,
    '<p>Áo</p>',
  ],
  [
    'every image and text of a figure with more in it',
    `<figure>${figure(1)}${figure(2)}<figcaption>Hai áo</figcaption></figure><figure>${tag(3)}<p>Bảng</p></figure>`,
    `${figure(1)}${figure(2)}<p>Hai áo</p>${figure(3)}<p>Bảng</p>`,
  ],
])('reads %s', (_what, html, result) => {
  expect(editorOf(html).getHTML()).toBe(result)
})

it('notices images from elsewhere in what is pasted', () => {
  expect(hasOtherImages(`<p>A</p>${tag(1)}`)).toBe(false)
  expect(hasOtherImages(`${tag(1)}<img src="file:///C:/a.png">`)).toBe(true)
})
