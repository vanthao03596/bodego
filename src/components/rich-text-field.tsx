import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useId, useRef, useState } from 'react'

import { cn } from '../lib/utils'
import { Button } from './button'
import { TextField } from './form-fields'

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
]

const htmlOf = (editor: Editor) => (editor.isEmpty ? '' : editor.getHTML())

/** Text with headings, lists and links, edited the way it will look. */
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
    },
    onUpdate: ({ editor: current }) => {
      shown.current = htmlOf(current)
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
    editor.commands.setContent(value, { emitUpdate: false })
  }, [editor, value])

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
      </span>
      <div
        className={cn(
          'rounded-md border border-gray-300 bg-white shadow-xs focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20 dark:border-gray-700 dark:bg-gray-900 dark:focus-within:border-blue-500',
          error && 'border-red-500 dark:border-red-500',
        )}
      >
        {!disabled && <Toolbar editor={editor} label={label} />}
        <EditorContent editor={editor} />
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

function Toolbar({ editor, label }: { editor: Editor; label: string }) {
  const [linking, setLinking] = useState(false)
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
      canLink: !current.state.selection.empty || current.isActive('link'),
    }),
  })
  const run = () => editor.chain().focus()
  const tools = [
    { name: 'Bold', on: active.bold, press: () => run().toggleBold().run() },
    { name: 'Italic', on: active.italic, press: () => run().toggleItalic().run() },
    {
      name: 'Heading',
      on: active.heading,
      press: () => run().toggleHeading({ level: 2 }).run(),
    },
    {
      name: 'Subheading',
      on: active.subheading,
      press: () => run().toggleHeading({ level: 3 }).run(),
    },
    { name: 'Bullets', on: active.bullets, press: () => run().toggleBulletList().run() },
    { name: 'Numbers', on: active.numbers, press: () => run().toggleOrderedList().run() },
  ]

  return (
    <div className="border-b border-gray-200 p-1 dark:border-gray-800">
      <div role="group" aria-label={`Formatting for ${label}`} className="flex flex-wrap gap-0.5">
        {tools.map(({ name, on, press }) => (
          <ToolButton key={name} on={on} onClick={press}>
            {name}
          </ToolButton>
        ))}
        <ToolButton
          on={active.link}
          disabled={!active.canLink}
          onClick={() => (active.link ? run().unsetLink().run() : setLinking(true))}
        >
          {active.link ? 'Remove link' : 'Link'}
        </ToolButton>
      </div>
      {linking && (
        <LinkForm
          onCancel={() => {
            setLinking(false)
            run().run()
          }}
          onApply={(href) => {
            setLinking(false)
            run().setLink({ href }).run()
          }}
        />
      )}
    </div>
  )
}

function ToolButton({
  on,
  ...props
}: { on: boolean } & Omit<React.ComponentPropsWithRef<typeof Button>, 'variant' | 'size'>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-pressed={on}
      // Keeps the selection in the text.
      onMouseDown={(event) => event.preventDefault()}
      className={cn(on && 'bg-gray-200 text-gray-900 dark:bg-gray-700 dark:text-gray-100')}
      {...props}
    />
  )
}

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
        label="Web address"
        type="url"
        autoComplete="off"
        ref={focus}
        className="min-w-48 flex-1"
        error={failed ? 'Enter an address such as https://example.com.' : undefined}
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
      <Button size="sm" className="mt-5.5" onClick={apply}>
        Add link
      </Button>
      <Button size="sm" variant="ghost" className="mt-5.5" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}
