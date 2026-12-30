import { Node } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { NodeSelection, Selection } from '@tiptap/pm/state'

import { imageUrl } from '../products/model'

/** The id in the address of an image of the library, also with the shop's own domain. */
function idIn(address: string) {
  const url = URL.parse(address, location.href)
  if (url?.origin !== location.origin) return undefined
  return /^\/images\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/.exec(url.pathname)?.[1]
}

/** Whether a text that someone copied elsewhere has images that aren't in the library. */
export const hasOtherImages = (html: string) =>
  [...new DOMParser().parseFromString(html, 'text/html').images].some(
    (image) => idIn(image.getAttribute('src') ?? '') === undefined,
  )

/** An image of the library, between paragraphs. The API takes out all others, so they aren't pasted either. */
export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  draggable: true,
  addAttributes: () => ({
    id: { renderHTML: ({ id }) => ({ src: imageUrl(String(id)) }) },
    alt: { default: '' },
  }),
  parseHTML: () => [
    {
      tag: 'img[src]',
      getAttrs: (image) => {
        const id = idIn(image.getAttribute('src') ?? '')
        return id !== undefined && { id }
      },
    },
  ],
  renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
  addNodeView:
    () =>
    ({ node }) => {
      const image = document.createElement('img')
      image.src = `${imageUrl(String(node.attrs.id))}?size=preview`
      image.alt = String(node.attrs.alt)
      return {
        dom: image,
        update: ({ type, attrs }) => {
          if (type !== node.type || attrs.id !== node.attrs.id) return false
          image.alt = String(attrs.alt)
          return true
        },
      }
    },
})

const selectedImage = ({ selection }: Editor['state']) =>
  selection instanceof NodeSelection && selection.node.type.name === ImageNode.name
    ? selection
    : undefined

/** What the selected image shows, in words. `undefined` when none is selected. */
export const imageAlt = ({ state }: Editor): string | undefined =>
  selectedImage(state)?.node.attrs.alt

export const describeImage = (editor: Editor, alt: string) =>
  editor.commands.command(({ state, tr }) => {
    const image = selectedImage(state)
    if (image) tr.setNodeAttribute(image.from, 'alt', alt)
    return image !== undefined
  })

/** Puts images below the paragraph with the cursor, and the cursor below them. */
export function insertImages(editor: Editor, ids: ReadonlyArray<string>) {
  const { $from, $to, empty } = editor.state.selection
  let from = $to.depth > 0 ? $to.after() : $to.pos
  let to = from
  if (empty && $from.depth === 1 && $from.parentOffset === 0) {
    // Above a paragraph that starts here, or in the place of an empty one.
    from = $from.before()
    if ($from.parent.content.size > 0) to = from
  }
  editor
    .chain()
    .command(({ state: { schema }, tr }) => {
      tr.replaceWith(
        from,
        to,
        ids.map((id) => schema.nodes.image.create({ id })),
      )
      const below = () => Selection.findFrom(tr.doc.resolve(from + ids.length), 1, true)
      // With the image itself selected, the next letter would take its place.
      if (!below()) tr.insert(tr.doc.content.size, schema.nodes.paragraph.create())
      tr.setSelection(below() ?? tr.selection)
      return true
    })
    .focus()
    .run()
}
