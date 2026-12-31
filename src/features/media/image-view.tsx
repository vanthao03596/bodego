import { NodeSelection, Selection } from '@tiptap/pm/state'
import { NodeViewWrapper } from '@tiptap/react'
import type { Editor, NodeViewProps } from '@tiptap/react'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { Toggle, ToggleGroup, ToggleIcon } from '@ui-sdk/react/toggle'
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@ui-sdk/react/toolbar'
import { createContext, use, useRef, useState } from 'react'

import { TextField } from '../../components/form-fields'
import { ChevronRightIcon, TrashIcon } from '../../components/icons'
import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '../../components/menu'
import { buttonLook } from '../../components/styles'
import { m } from '../../lib/text'
import { imageUrl } from '../products/model'
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon } from './icons'

/** What a description says about an image in it. */
export interface ImageAttributes {
  id: string
  /** What it shows, for people who can't see it. */
  alt: string
  /** Under the image, for everyone. */
  caption: string
  align: (typeof SIDES)[number]
  /** In percent of the text's width, at most. */
  width: (typeof WIDTHS)[number]
}

export const SIDES = ['left', 'center', 'right'] as const
export const WIDTHS = ['25', '50', '75', '100'] as const
export const MAX_CAPTION = 300

const sideLooks = {
  left: { name: m.align_left, icon: <AlignLeftIcon /> },
  center: { name: m.align_center, icon: <AlignCenterIcon /> },
  right: { name: m.align_right, icon: <AlignRightIcon /> },
}

/** Whether the descriptions inside can be changed. The images in them are drawn apart from their editor. */
export const Editable = createContext(true)

/** An image in the editor: its caption is written right below it, and its tools show once it's selected. */
export function ImageView({ editor, node, selected, getPos }: NodeViewProps) {
  const editable = use(Editable)
  const { id, alt, caption } = node.attrs as ImageAttributes
  const [text, setText] = useDraft(caption)
  const box = useRef<HTMLDivElement>(null)

  const change = (attributes: Partial<ImageAttributes>) =>
    editor.commands.command(({ tr }) => {
      const pos = getPos()
      if (pos === undefined) return false
      tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)?.attrs, ...attributes })
      tr.setSelection(NodeSelection.create(tr.doc, pos))
      return true
    })
  const select = () => editor.commands.setNodeSelection(getPos() ?? 0)

  return (
    <NodeViewWrapper ref={box}>
      <div className="relative">
        <img src={imageUrl(id)} alt={alt} loading="lazy" />
        {selected && editable && (
          <ImageTools
            image={node.attrs as ImageAttributes}
            onChange={change}
            onAlign={(align) => {
              // An image as wide as the text stands on both sides at once: it gets smaller, to go to one.
              const image = box.current!.querySelector('img')!
              const column = box.current!.parentElement!.parentElement!
              const { paddingLeft, paddingRight } = getComputedStyle(column)
              const room = column.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
              change({ align, ...(image.offsetWidth >= room - 1 && { width: '50' }) })
            }}
            onCaption={() => box.current && focusCaption(box.current)}
            onRemove={() => editor.chain().focus().deleteSelection().run()}
            onLeave={() => editor.view.focus()}
          />
        )}
      </div>
      <figcaption>
        <textarea
          rows={1}
          aria-label={m.image_caption()}
          placeholder={editable ? m.write_caption() : undefined}
          readOnly={!editable}
          tabIndex={selected && editable ? 0 : -1}
          maxLength={MAX_CAPTION}
          value={text}
          onFocus={select}
          onChange={(event) => {
            const next = event.target.value.replaceAll(/\s/g, ' ')
            setText(next)
            change({ caption: next })
          }}
          onKeyDown={(event) => {
            const { selectionStart: start, selectionEnd: end, value } = event.currentTarget
            const { key, nativeEvent } = event
            if (nativeEvent.isComposing) return
            if (key === 'Escape' || (key === 'ArrowUp' && end === 0)) {
              event.preventDefault()
              editor.view.focus()
            } else if (key === 'Enter' || (key === 'ArrowDown' && start === value.length)) {
              event.preventDefault()
              writeBelow(editor, getPos() ?? 0)
            }
          }}
        />
      </figcaption>
    </NodeViewWrapper>
  )
}

/** Text that someone writes. The editor gives it back a moment later, when the cursor would jump to its end. */
function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved)
  const [last, setLast] = useState(saved)
  if (last !== saved) {
    setLast(saved)
    setDraft(saved)
  }
  return [draft, setDraft] as const
}

export function focusCaption(image: HTMLElement) {
  const caption = image.querySelector<HTMLTextAreaElement>('figcaption textarea')
  caption?.focus({ preventScroll: true })
  caption?.scrollIntoView({ block: 'nearest' }) // Unlike the focus, not behind the bar with the save button.
  caption?.setSelectionRange(caption.value.length, caption.value.length)
  return caption
}

/** Goes on with the text below an image. Starts one there if there's none, or another image. */
export function writeBelow(editor: Editor, image: number) {
  editor
    .chain()
    .command(({ state: { schema }, tr }) => {
      const below = tr.doc.resolve(image + 1)
      if (!below.nodeAfter || below.nodeAfter.type === tr.doc.nodeAt(image)?.type)
        tr.insert(below.pos, schema.nodes.paragraph.create())
      tr.setSelection(Selection.near(tr.doc.resolve(below.pos)))
      return true
    })
    .focus()
    .run()
}

function ImageTools({
  image: { alt, align, width },
  onChange,
  onAlign,
  onCaption,
  onRemove,
  onLeave,
}: {
  image: ImageAttributes
  onChange: (attributes: Partial<ImageAttributes>) => void
  onAlign: (align: ImageAttributes['align']) => void
  onCaption: () => void
  onRemove: () => void
  onLeave: () => void
}) {
  const [text, setText] = useDraft(alt)
  const [describing, setDescribing] = useState(false)
  return (
    <div className="image-tools">
      <Toolbar
        aria-label={m.image_tools()}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.contains(event.target as Element))
            onLeave()
        }}
      >
        <ToggleGroup
          aria-label={m.align_image()}
          value={[align]}
          deselectable={false}
          onValueChange={([value]) => onAlign(value)}
        >
          {SIDES.map((side) => (
            <Toggle key={side} value={side} aria-label={sideLooks[side].name()}>
              <ToggleIcon>{sideLooks[side].icon}</ToggleIcon>
            </Toggle>
          ))}
        </ToggleGroup>
        <ToolbarSeparator className="@max-[30rem]:hidden" />
        <Menu>
          <ToolbarButton
            render={<MenuTrigger variant="ghost" />}
            aria-label={m.image_width({ width })}
          >
            <span>{width}%</span>
            <ChevronRightIcon className="size-3.5 rotate-90" />
          </ToolbarButton>
          <MenuContent>
            <MenuRadioGroup value={width} onValueChange={(value) => onChange({ width: value })}>
              {WIDTHS.map((value) => (
                <MenuRadioItem key={value} value={value} closeOnSelect>
                  {value}%
                  <MenuItemIndicator className="ml-auto" />
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
        {/* Below a tall image, the caption can be out of sight. */}
        <ToolbarButton className="@max-[30rem]:hidden" onClick={onCaption}>
          {m.caption()}
        </ToolbarButton>
        <Popover open={describing} onOpenChange={setDescribing}>
          <ToolbarButton render={<PopoverTrigger />} {...buttonLook({ variant: 'ghost' })}>
            {m.products_image_description()}
          </ToolbarButton>
          <PopoverContent
            className="w-80 max-w-[calc(100vw-2rem)] text-start"
            aria-label={m.products_image_description()}
          >
            <TextField
              label={m.products_image_description()}
              hint={m.products_for_people_who_cant_see()}
              placeholder={m.products_white_t_shirt_front()}
              autoComplete="off"
              maxLength={200}
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                onChange({ alt: event.target.value })
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault() // Doesn't submit the form around it.
                setDescribing(false)
              }}
            />
            <PopoverClose>{m.products_done()}</PopoverClose>
          </PopoverContent>
        </Popover>
        <ToolbarSeparator className="@max-[30rem]:hidden" />
        <ToolbarButton
          aria-label={m.products_remove_image()}

          onClick={onRemove}
        >
          <TrashIcon />
        </ToolbarButton>
      </Toolbar>
    </div>
  )
}
