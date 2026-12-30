import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { expect, it } from 'vitest'

import { describeImage, hasOtherImages, imageAlt, ImageNode, insertImages } from './image-node'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const tag = (n: number, alt = '') => `<img src="/images/${id(n)}" alt="${alt}">`
const editorOf = (content: string) =>
  new Editor({ extensions: [StarterKit, ImageNode], content, element: null })

it.each([
  [
    'above a text, with the cursor at its start',
    '<p>Vải mềm</p>',
    1,
    `${tag(1)}${tag(2)}<p>|Vải mềm</p>`,
  ],
  [
    'below it, with the cursor inside',
    '<p>Vải mềm</p><p>Bền</p>',
    4,
    `<p>Vải mềm</p>${tag(1)}${tag(2)}<p>|Bền</p>`,
  ],
  [
    'in the place of an empty one',
    '<p>Vải</p><p></p><p>Bền</p>',
    6,
    `<p>Vải</p>${tag(1)}${tag(2)}<p>|Bền</p>`,
  ],
  [
    'below what is selected, which stays',
    '<p>Vải mềm</p>',
    { from: 2, to: 5 },
    `<p>Vải mềm</p>${tag(1)}${tag(2)}<p>|</p>`,
  ],
  [
    'inside a point of a list',
    '<ul><li><p>Mềm</p></li><li><p>Bền</p></li></ul>',
    4,
    `<ul><li><p>Mềm</p>${tag(1)}${tag(2)}</li><li><p>|Bền</p></li></ul>`,
  ],
])('inserts images %s', (_where, html, selection, result) => {
  const editor = editorOf(html)
  editor.commands.setTextSelection(selection)
  insertImages(editor, [id(1), id(2)])
  editor.commands.insertContent('|')
  expect(editor.getHTML()).toBe(result)
})

it('describes the selected image, and only takes those of the library', () => {
  const editor = editorOf(
    `<p>A</p><img src="https://example.com/a.png"><img src="${location.origin}/images/${id(1)}?size=preview"><img src="/v1/me"><p>B</p>`,
  )
  expect(editor.getHTML()).toBe(`<p>A</p>${tag(1)}<p>B</p>`)
  expect(imageAlt(editor)).toBeUndefined()
  editor.commands.setNodeSelection(3)
  expect(describeImage(editor, 'Mặt trước')).toBe(true)
  expect(describeImage(editor, 'Mặt sau')).toBe(true)
  expect(editor.getHTML()).toBe(`<p>A</p>${tag(1, 'Mặt sau')}<p>B</p>`)
})

it('notices images from elsewhere in what is pasted', () => {
  expect(hasOtherImages(`<p>A</p>${tag(1)}`)).toBe(false)
  expect(hasOtherImages(`${tag(1)}<img src="file:///C:/a.png">`)).toBe(true)
})
