import { NodeSelection, Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { Node, ReactNodeViewRenderer } from '@tiptap/react'
import type { Editor } from '@tiptap/react'

import { imageUrl } from '../products/model'
import { focusCaption, ImageView, MAX_CAPTION, SIDES, WIDTHS, writeBelow } from './image-view'
import type { ImageAttributes } from './image-view'
import { tableIn } from './table-node'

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

/** How an image stands in the text. `undefined` when it isn't in the library. */
function imageIn(element: HTMLElement): ImageAttributes | undefined {
  const images = element.matches('img') ? [element] : element.querySelectorAll('img')
  const caption = element.querySelector('figcaption')?.textContent ?? ''
  // Pages from elsewhere also have figures with several images, or with a table.
  if (images.length !== 1 || element.textContent.trim() !== caption.trim()) return undefined
  const [image] = images
  const id = idIn(image.getAttribute('src') ?? '')
  const { align, width } = element.dataset
  return id === undefined
    ? undefined
    : {
        id,
        alt: image.getAttribute('alt') ?? '',
        caption: caption.replaceAll(/\s+/g, ' ').trim().slice(0, MAX_CAPTION),
        align: SIDES.find((side) => side === align) ?? 'center',
        width: WIDTHS.find((one) => one === width) ?? '100',
      }
}

/** Nothing is read from or written to attributes of the same name. */
const ownAttribute = { parseHTML: () => null, rendered: false }

/**
 * An image of the library, between paragraphs, with a caption. The API takes out all others, so they
 * aren't pasted either.
 */
export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  draggable: true,
  addAttributes: () => ({
    id: ownAttribute,
    alt: { ...ownAttribute, default: '' },
    caption: { ...ownAttribute, default: '' },
    align: { ...ownAttribute, default: 'center' },
    width: { ...ownAttribute, default: '100' },
  }),
  parseHTML: () =>
    ['figure', 'img[src]'].map((tag) => ({
      tag,
      getAttrs: (element) => imageIn(element) ?? false,
    })),
  renderHTML({ node }) {
    const { id, alt, caption, align, width } = node.attrs as ImageAttributes
    const text = caption.trim()
    return [
      'figure',
      {
        'data-align': align === 'center' ? null : align,
        'data-width': width === '100' ? null : width,
      },
      ['img', { src: imageUrl(id), alt }],
      ...(text ? [['figcaption', {}, text]] : []),
    ]
  },
  addNodeView: () =>
    ReactNodeViewRenderer(ImageView, {
      as: 'figure',
      attrs: ({ node }) => ({
        'data-align': String(node.attrs.align),
        'data-width': String(node.attrs.width),
      }),
      // The caption and the tools work by themselves, but files dropped on them go into the text.
      stopEvent: ({ event }) =>
        !/^dr[ao]/.test(event.type) &&
        event.target instanceof Element &&
        event.target.closest('figcaption, [role=toolbar]') !== null,
    }),
  priority: 200, // Its keys come before those of lists and paragraphs.
  addProseMirrorPlugins() {
    const { editor } = this
    return [
      new Plugin({
        props: {
          handleKeyDown: (view, event) => leaveImage(editor, view, event),
          handleDOMEvents: { beforeinput: captionImage },
        },
      }),
    ]
  },
})

/** What shows the image that is selected. */
function selectedImage(view: EditorView) {
  const { selection } = view.state
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== ImageNode.name)
    return undefined
  const image = view.nodeDOM(selection.from)
  return image instanceof HTMLElement ? image : undefined
}

/** With an image selected, a letter goes into its caption, not in the place of it. Tab goes to its tools. */
function leaveImage(editor: Editor, view: EditorView, event: KeyboardEvent) {
  const image = selectedImage(view)
  if (!image) return false
  if (event.key === 'Tab' && !event.shiftKey) {
    image.querySelector<HTMLElement>('[role=toolbar] button')?.focus()
    return true
  }
  if (event.key === 'Enter') {
    writeBelow(editor, view.state.selection.from)
    return true
  }
  const writes =
    (event.key.length === 1 && event.ctrlKey === event.altKey && !event.metaKey) ||
    event.key === 'Process' ||
    event.key === 'Unidentified'
  if (writes) focusCaption(image)
  return false
}

/** The same for text that comes without a key, such as an emoji or what someone dictates. */
function captionImage(view: EditorView, event: InputEvent) {
  const image = event.target === view.dom && event.data ? selectedImage(view) : undefined
  if (!image) return false
  event.preventDefault()
  const caption = focusCaption(image)
  caption?.setRangeText(event.data!, caption.value.length, caption.value.length, 'end')
  caption?.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}

/** Puts images below the paragraph or the table with the cursor. The last one is selected, for its caption and tools. */
export function insertImages(editor: Editor, ids: ReadonlyArray<string>) {
  const { $from, $to, empty } = editor.state.selection
  let from = tableIn(editor)?.after ?? ($to.depth > 0 ? $to.after() : $to.pos)
  let to = from
  if (empty && $from.depth === 1 && $from.parentOffset === 0) {
    // Above a paragraph that starts here, or in the place of an empty one.
    from = $from.before()
    if ($from.parent.content.size > 0) to = from
  }
  editor
    .chain()
    .command(({ state: { schema }, tr }) => {
      const images = ids.map((id) => schema.nodes.image.create({ id }))
      tr.replaceWith(from, to, images)
      tr.setSelection(NodeSelection.create(tr.doc, from + ids.length - 1))
      return true
    })
    .focus()
    .run()
}
