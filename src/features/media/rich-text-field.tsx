import { Selection } from '@tiptap/pm/state'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Toggle } from '@ui-sdk/react/toggle'
import { ToolbarButton, Toolbar as UiToolbar } from '@ui-sdk/react/toolbar'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/button'
import { TextField } from '../../components/form-fields'
import { toast } from '../../components/toaster'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { hasOtherImages, ImageNode, insertImages } from './image-node'
import { Editable } from './image-view'
import { MediaPicker } from './picker'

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
}

/** What the API keeps of a description; it takes out anything else. */
const extensions = [
  StarterKit.configure({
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
]

/** Without the empty paragraph that the editor keeps at the end, to go on writing below a list or an image. */
const htmlOf = (editor: Editor) =>
  editor.isEmpty ? '' : editor.getHTML().replace(/(<p><\/p>)+$/, '')

/** The images among files that are dropped or pasted. Says which ones aren't. */
function imagesIn({ files }: DataTransfer) {
  const all = [...files]
  const other = all.find(({ type }) => !type.startsWith('image/'))
  if (other) toast.error(m.products_isnt_image({ name: other.name }))
  return all.filter(({ type }) => type.startsWith('image/'))
}

/** Text with headings, lists, links and images of the library, edited the way it will look. */
export function RichTextField({
  label,
  value,
  onValueChange,
  onBlur,
  disabled = false,
  error,
}: RichTextFieldProps) {
  const labelId = useId()
  /** The value this editor shows. The API may write the same text in another way. */
  const shown = useRef(value)
  /** The same in this editor's way. Only another text is a change: a click alone can update the editor. */
  const written = useRef('')
  /** The library is open, to upload these files or to choose from it. */
  const [picking, setPicking] = useState<ReadonlyArray<File>>()
  const editor = useEditor({
    extensions,
    content: value,
    editable: !disabled,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        class: 'rich-text min-h-32 px-3 py-2 text-sm outline-none',
      },
      transformPastedHTML: (html) => {
        if (hasOtherImages(html)) toast.error(m.images_left_out())
        return html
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
      written.current = htmlOf(current)
      // Adds the empty paragraph at the end now, not in the middle of the first tap: that one would be lost.
      current.view.dispatch(current.state.tr.setMeta('addToHistory', false))
    },
    onUpdate: ({ editor: current }) => {
      const html = htmlOf(current)
      if (html === written.current) return
      written.current = shown.current = html
      onValueChange(html)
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
    editor.commands.setContent(value, { emitUpdate: false })
    written.current = htmlOf(editor)
  }, [editor, value])

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="text-[0.8125rem] font-medium">
        {label}
      </span>
      <div
        className={cn(
          'rounded-md border border-input bg-surface focus-within:border-ring focus-within:outline-2 focus-within:outline-ring',
          error && 'border-danger',
        )}
      >
        {!disabled && <Toolbar editor={editor} label={label} onImage={() => setPicking([])} />}
        <Editable value={!disabled}>
          <EditorContent editor={editor} />
        </Editable>
      </div>
      {error && (
        <p role="alert" className="text-[0.8125rem] text-danger">
          {error}
        </p>
      )}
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

function Toolbar({
  editor,
  label,
  onImage,
}: {
  editor: Editor
  label: string
  onImage: () => void
}) {
  const [asking, setAsking] = useState(false)
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      heading: current.isActive('heading', { level: 2 }),
      subheading: current.isActive('heading', { level: 3 }),
      bullets: current.isActive('bulletList'),
      numbers: current.isActive('orderedList'),
      link: current.isActive('link'),
      // A link needs text to be on.
      canLink:
        current.isActive('link') ||
        (!current.state.selection.empty && !current.isActive(ImageNode.name)),
    }),
  })
  const run = () => editor.chain().focus()
  const tools = [
    { name: m.bold(), on: active.bold, press: () => run().toggleBold().run() },
    { name: m.italic(), on: active.italic, press: () => run().toggleItalic().run() },
    {
      name: m.heading(),
      on: active.heading,
      press: () => run().toggleHeading({ level: 2 }).run(),
    },
    {
      name: m.subheading(),
      on: active.subheading,
      press: () => run().toggleHeading({ level: 3 }).run(),
    },
    { name: m.bullets(), on: active.bullets, press: () => run().toggleBulletList().run() },
    { name: m.numbers(), on: active.numbers, press: () => run().toggleOrderedList().run() },
  ]

  return (
    <div className="rounded-t-md border-b border-border bg-surface p-1 md:sticky md:top-0 md:z-10">
      <UiToolbar aria-label={m.formatting_for({ label })} className="border-0 p-0">
        {tools.map(({ name, on, press }) => (
          <ToolButton key={name} pressed={on} onPressedChange={press}>
            {name}
          </ToolButton>
        ))}
        <ToolButton
          pressed={active.link}
          disabled={!active.canLink}
          onPressedChange={() => (active.link ? run().unsetLink().run() : setAsking(true))}
        >
          {active.link ? m.remove_link() : m.link()}
        </ToolButton>
        <ToolbarButton onMouseDown={keepSelection} onClick={onImage}>
          {m.insert_image()}
        </ToolbarButton>
      </UiToolbar>
      {asking && (
        <LinkForm
          onCancel={() => {
            setAsking(false)
            run().run()
          }}
          onApply={(href) => {
            setAsking(false)
            run().setLink({ href }).run()
          }}
        />
      )}
    </div>
  )
}

/** Pressing a button of the toolbar leaves the selection in the text. */
const keepSelection = (event: React.MouseEvent) => event.preventDefault()

const ToolButton = (props: React.ComponentProps<typeof Toggle>) => (
  <Toggle onMouseDown={keepSelection} {...props} />
)

/** "shop.vn/sale" to "https://shop.vn/sale"; undefined if it can't be a link. */
export function toLink(text: string) {
  const clean = text.trim()
  if (/^(mailto|tel):\S+$/i.test(clean)) return clean
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(clean) ? clean : `https://${clean}`)
  return url && /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : undefined
}

/** For a box the person just asked for. Outside the component, so it only runs once. */
const focus = (input: HTMLInputElement | null) => input?.focus()

function LinkForm({
  onApply,
  onCancel,
}: {
  onApply: (href: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  const apply = () => {
    const href = toLink(text)
    if (href) onApply(href)
    else setFailed(true)
  }
  return (
    <div className="flex flex-wrap items-start gap-2 p-2">
      <TextField
        label={m.web_address()}
        type="url"
        autoComplete="off"
        ref={focus}
        className="min-w-48 flex-1"
        error={failed ? m.enter_address_such_as_https() : undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setFailed(false)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault() // Doesn't submit the form around it.
          if (event.key === 'Enter') apply()
          else onCancel()
        }}
      />
      <Button className="mt-label" onClick={apply}>
        {m.add_link()}
      </Button>
      <Button variant="ghost" className="mt-label" onClick={onCancel}>
        {m.cancel()}
      </Button>
    </div>
  )
}
