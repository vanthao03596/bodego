import { Selection } from '@tiptap/pm/state'
import { EditorContent, createDocument, useEditor } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useId, useRef, useState } from 'react'

import { toast } from '../../components/toaster'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { hasOtherImages, ImageNode, insertImages } from './image-node'
import { Editable } from './image-view'
import { tidy } from './pasted'
import { MediaPicker } from './picker'
import { RichTextToolbar } from './rich-text-toolbar'
import { tableNodes } from './table-node'

/** How many images can be inserted at once. */
const MAX_IMAGES = 20

interface RichTextFieldProps {
  label: string
  /** HTML. Empty text is an empty string. */
  value: string
  onValueChange: (html: string) => void
  onBlur?: () => void
  disabled?: boolean
  error?: string
  /** A part of a page in the website's editor: in a narrow column, and with changes that the page undoes. */
  inPage?: boolean
}

/** What the API keeps of a text; it takes out anything else. */
const extensionsWith = (undo: object | false) => [
  StarterKit.configure({
    undoRedo: undo,
    heading: { levels: [2, 3] },
    code: false,
    codeBlock: false,
    link: {
      openOnClick: false,
      protocols: ['mailto', 'tel'],
      HTMLAttributes: { rel: 'nofollow', target: null },
    },
  }),
  ImageNode,
  ...tableNodes,
]
const extensions = extensionsWith({})
const extensionsInPage = extensionsWith(false)

/** Without the empty paragraph that the editor keeps at the end, to go on writing below a list or an image. */
const htmlOf = (editor: Editor) =>
  editor.isEmpty ? '' : editor.getHTML().replace(/(<p><\/p>)+$/, '')

/** Changes only what differs, so that the cursor and the images stay where they are. */
function follow(editor: Editor, value: string) {
  const { state, schema } = editor
  let next = createDocument(value, schema)
  if (next.lastChild?.type.name !== 'paragraph') {
    next = next.copy(next.content.addToEnd(schema.nodes.paragraph.create()))
  }
  const start = state.doc.content.findDiffStart(next.content)
  const end = state.doc.content.findDiffEnd(next.content)
  if (start === null || !end) return
  // The same letter twice can count for both ends.
  const shared = Math.max(0, start - Math.min(end.a, end.b))
  const { tr } = state
  tr.replace(start, end.a + shared, next.slice(start, end.b + shared))
  if (!tr.doc.eq(next)) editor.commands.setContent(value, { emitUpdate: false })
  else editor.view.dispatch(tr.setMeta('preventUpdate', true).setMeta('addToHistory', false))
}

/** The images among files that are dropped or pasted. Says which ones aren't. */
function imagesIn({ files }: DataTransfer) {
  const all = [...files]
  const other = all.find(({ type }) => !type.startsWith('image/'))
  if (other) toast.error(m.products_isnt_image({ name: other.name }))
  return all.filter(({ type }) => type.startsWith('image/'))
}

/** Text with headings, lists, links, tables and images of the library, edited the way it will look. */
export function RichTextField({
  label,
  value,
  onValueChange,
  onBlur,
  disabled = false,
  error,
  inPage = false,
}: RichTextFieldProps) {
  const labelId = useId()
  const errorId = useId()
  /** The value this editor shows. The API may write the same text in another way. */
  const shown = useRef(value)
  /** The same in this editor's way. Only another text is a change: a click alone can update the editor. */
  const written = useRef('')
  /** The last value from outside, in both ways: whoever takes back what they typed has changed nothing. */
  const given = useRef({ value, written: '' })
  /** The library is open, to upload these files or to choose from it. */
  const [picking, setPicking] = useState<ReadonlyArray<File>>()
  const editor = useEditor({
    extensions: inPage ? extensionsInPage : extensions,
    content: value,
    editable: !disabled,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        ...(error && { 'aria-invalid': 'true', 'aria-describedby': errorId }),
        class: cn(
          'rich-text px-3 py-2 text-sm outline-none',
          inPage ? 'min-h-[calc(100dvh-14.5rem)] md:min-h-[calc(100dvh-11.5rem)]' : 'min-h-32',
        ),
      },
      transformPastedHTML: (html) => {
        if (hasOtherImages(html)) toast.error(m.images_left_out())
        return tidy(html)
      },
      handlePaste: (_view, { clipboardData: data }) => {
        // Word and Excel add a picture of the text that was copied.
        if (!data || data.files.length === 0 || data.getData('text/plain')) return false
        const images = imagesIn(data)
        if (images.length > 0) setPicking(images)
        return true
      },
      handleDrop: (view, { dataTransfer: data, clientX, clientY }, _slice, moved) => {
        if (!data || data.files.length === 0 || moved) return false
        const images = imagesIn(data)
        const place = view.posAtCoords({ left: clientX, top: clientY })
        if (place && images.length > 0) {
          const { doc, tr } = view.state
          view.dispatch(tr.setSelection(Selection.near(doc.resolve(place.pos))))
          setPicking(images)
        }
        return true
      },
    },
    onCreate: ({ editor: current }) => {
      written.current = given.current.written = htmlOf(current)
      // Adds the empty paragraph at the end now, not in the middle of the first tap: that one would be lost.
      current.view.dispatch(current.state.tr.setMeta('addToHistory', false))
    },
    onUpdate: ({ editor: current }) => {
      const html = htmlOf(current)
      if (html === written.current) return
      written.current = html
      shown.current = html === given.current.written ? given.current.value : html
      onValueChange(shown.current)
    },
    onBlur,
  })

  useEffect(() => {
    editor.setEditable(!disabled, false)
  }, [editor, disabled])
  // Follows changes from outside, such as a saved form or a refreshed record.
  useEffect(() => {
    if (value === shown.current) return
    shown.current = value
    follow(editor, value)
    written.current = htmlOf(editor)
    given.current = { value, written: written.current }
  }, [editor, value])

  const problem = error && (
    <p
      id={errorId}
      role="alert"
      className={cn('text-[0.8125rem] text-danger', inPage && 'px-2 py-1')}
    >
      {error}
    </p>
  )
  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className={inPage ? 'sr-only' : 'text-[0.8125rem] font-medium'}>
        {label}
      </span>
      <div
        className={cn(
          'rounded-md border border-input bg-surface focus-within:border-ring focus-within:outline-2 focus-within:outline-ring',
          error && 'border-danger',
          inPage && '[--image-tools:6.25rem]',
        )}
      >
        {!disabled && (
          <RichTextToolbar
            editor={editor}
            label={label}
            inPage={inPage}
            onImage={() => setPicking([])}
          >
            {/* A text that is too long would hide it below. */}
            {inPage && problem}
          </RichTextToolbar>
        )}
        <Editable value={!disabled}>
          <EditorContent editor={editor} className="@container" />
        </Editable>
      </div>
      {!inPage && problem}
      {picking && (
        <MediaPicker
          title={m.insert_images()}
          max={MAX_IMAGES}
          files={picking}
          onPick={(ids) => insertImages(editor, ids)}
          onClose={() => setPicking(undefined)}
          finalFocus={() => editor.view.dom}
        />
      )}
    </div>
  )
}
