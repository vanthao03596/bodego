import { useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { Toggle, ToggleIcon } from '@ui-sdk/react/toggle'
import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar'
import { useEffect, useState } from 'react'

import { Button } from '../../components/button'
import { TextField } from '../../components/form-fields'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import {
  AddImageIcon,
  BoldIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  NumbersIcon,
  SubheadingIcon,
} from './icons'
import { ImageNode } from './image-node'
import { TableMenu } from './table-menu'
import { tableIn } from './table-node'

/** What can be done with the text. In a narrow column the tools are icons, in one row. */
export function RichTextToolbar({
  editor,
  label,
  inPage,
  onImage,
  children,
}: {
  editor: Editor
  label: string
  inPage: boolean
  onImage: () => void
  /** Stays in sight with the tools. */
  children?: React.ReactNode
}) {
  /** The address of the link that is being changed, empty for a new one. */
  const [asking, setAsking] = useState<string>()
  useEffect(() => {
    // Back in the text, the cursor may be in another link.
    const close = () => setAsking(undefined)
    editor.on('focus', close)
    return () => {
      editor.off('focus', close)
    }
  }, [editor])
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
      image: current.isActive(ImageNode.name),
      table: tableIn(current) !== undefined,
    }),
  })
  const run = () => editor.chain().focus()
  const tools = [
    {
      name: m.bold(),
      keys: 'Ctrl+B',
      icon: <BoldIcon />,
      on: active.bold,
      press: () => run().toggleBold().run(),
    },
    {
      name: m.italic(),
      keys: 'Ctrl+I',
      icon: <ItalicIcon />,
      on: active.italic,
      press: () => run().toggleItalic().run(),
    },
    {
      name: m.heading(),
      icon: <HeadingIcon />,
      on: active.heading,
      disabled: active.table,
      press: () => run().toggleHeading({ level: 2 }).run(),
    },
    {
      name: m.subheading(),
      icon: <SubheadingIcon />,
      on: active.subheading,
      disabled: active.table,
      press: () => run().toggleHeading({ level: 3 }).run(),
    },
    {
      name: m.bullets(),
      icon: <ListIcon />,
      on: active.bullets,
      press: () => run().toggleBulletList().run(),
    },
    {
      name: m.numbers(),
      icon: <NumbersIcon />,
      on: active.numbers,
      press: () => run().toggleOrderedList().run(),
    },
    {
      name: m.link(),
      icon: <LinkIcon />,
      on: active.link,
      disabled: active.image,
      press: (_pressed: boolean, details: { cancel: () => void }) => {
        details.cancel() // It only opens the form, and is pressed for as long as the cursor is in a link.
        const { href } = editor.getAttributes('link') as { href?: string }
        setAsking(asking === undefined ? (href ?? '') : undefined)
      },
    },
  ]

  return (
    <div
      className={cn(
        'rounded-t-md border-b border-border bg-surface p-1',
        // In the page's editor, the name of the block is above it.
        inPage ? 'sticky top-12 z-10' : 'md:sticky md:top-0 md:z-10',
      )}
    >
      <Toolbar
        aria-label={m.formatting_for({ label })}
        className={cn(
          'border-0 p-0',
          // Fingers need larger buttons: these share one row, however narrow.
          inPage &&
            'gap-0.5 pointer-coarse:flex pointer-coarse:flex-nowrap pointer-coarse:*:h-control pointer-coarse:*:min-w-0 pointer-coarse:*:flex-1 pointer-coarse:*:px-0',
        )}
      >
        {tools.map(({ name, keys, icon, on, disabled, press }) => (
          <Toggle
            key={name}
            pressed={on}
            disabled={disabled}
            onMouseDown={keepSelection}
            onPressedChange={press}
            {...(inPage && { 'aria-label': name, title: keys ? `${name} (${keys})` : name })}
          >
            {inPage ? <ToggleIcon>{icon}</ToggleIcon> : name}
          </Toggle>
        ))}
        <ToolbarButton
          onMouseDown={keepSelection}
          onClick={onImage}
          {...(inPage && { 'aria-label': m.insert_image(), title: m.insert_image() })}
        >
          {inPage ? <AddImageIcon /> : m.insert_image()}
        </ToolbarButton>
        <TableMenu editor={editor} iconOnly={inPage} onMouseDown={keepSelection} />
      </Toolbar>
      {asking !== undefined && (
        <LinkForm
          address={asking}
          narrow={inPage}
          onCancel={() => run().run()}
          onApply={(href, text) => {
            if (active.link || !editor.state.selection.empty) {
              run().extendMarkRange('link').setLink({ href }).run()
              return
            }
            // Nothing is selected: the address itself is what people click on.
            const link = { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }
            run()
              .insertContent([link, { type: 'text', text: ' ' }])
              .run()
          }}
          onRemove={() => run().extendMarkRange('link').unsetLink().run()}
        />
      )}
      {children}
    </div>
  )
}

/** Pressing a button of the toolbar leaves the selection in the text. */
const keepSelection = (event: React.MouseEvent) => event.preventDefault()

/** "shop.vn/sale" to "https://shop.vn/sale", "/san-pham" as it is; undefined if it can't be a link. */
export function toLink(text: string) {
  const clean = text.trim()
  if (/^((mailto|tel):\S+|\/([^\s/\\]\S*)?)$/i.test(clean)) return clean
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(clean) ? clean : `https://${clean}`)
  return url && /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : undefined
}

/** For a box the person just asked for. Outside the component, so it only runs once. */
const focus = (input: HTMLInputElement | null) => input?.focus()

function LinkForm({
  address,
  narrow,
  onApply,
  onCancel,
  onRemove,
}: {
  address: string
  /** The buttons go below the address. */
  narrow: boolean
  onApply: (href: string, text: string) => void
  onCancel: () => void
  onRemove: () => void
}) {
  const [text, setText] = useState(address)
  const [failed, setFailed] = useState(false)
  const button = narrow ? undefined : 'mt-label'
  const apply = () => {
    const href = toLink(text)
    if (href) onApply(href, text.trim())
    else setFailed(true)
  }
  return (
    <div className="flex flex-wrap items-start gap-2 p-2">
      <TextField
        label={m.web_address()}
        type="url"
        autoComplete="off"
        ref={focus}
        className={narrow ? 'basis-full' : 'min-w-48 flex-1'}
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
      <Button className={button} onClick={apply}>
        {address ? m.change_link() : m.add_link()}
      </Button>
      {address && (
        <Button className={button} onClick={onRemove}>
          {m.remove_link()}
        </Button>
      )}
      <Button variant="ghost" className={button} onClick={onCancel}>
        {m.cancel()}
      </Button>
    </div>
  )
}
