import type { TiptapEditorHTMLElement } from '@tiptap/react'

import { Button } from '../../../components/button'
import { blank } from '../../../features/website/model'
import { counted } from '../../../lib/format'
import { m } from '../../../lib/text'

/** The first words in brackets of a formatted text, some of which can be bold. */
function firstBlank(article: Element) {
  for (const paragraph of article.querySelectorAll('p, h2, h3, h4')) {
    const [found] = paragraph.textContent.matchAll(blank)
    if (!found) continue
    const range = document.createRange()
    const [start, end] = [found.index, found.index + found[0].length]
    const texts = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
    let before = 0
    while (texts.nextNode()) {
      const { currentNode: text } = texts
      const after = before + (text.nodeValue?.length ?? 0)
      if (before <= start && start < after) range.setStart(text, start - before)
      if (before < end && end <= after) range.setEnd(text, end - before)
      before = after
    }
    return { paragraph, range }
  }
  return undefined
}

/**
 * Selects the first words in brackets among these settings, to type over them. What was just opened
 * takes a moment to be there, and the editor of an article even has to load.
 */
export function selectBlank(settings: () => Element | null, tries = 30) {
  const fields = settings()?.querySelectorAll<HTMLElement>(
    'input[type="text"], input:not([type]), textarea, [contenteditable="true"]',
  )
  for (const field of fields ?? []) {
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      const [found] = field.value.matchAll(blank)
      if (!found) continue
      field.setSelectionRange(found.index, found.index + found[0].length)
      // Only getting the focus scrolls a long text to what is selected.
      field.blur()
      field.focus()
      field.scrollIntoView({ block: 'center' })
      return
    }
    const found = firstBlank(field)
    if (!found) continue
    // The editor puts the selection of its own back over one that it isn't told of.
    const { editor } = field as TiptapEditorHTMLElement
    if (!editor) continue
    const { startContainer, startOffset, endContainer, endOffset } = found.range
    const from = editor.view.posAtDOM(startContainer, startOffset)
    const to = editor.view.posAtDOM(endContainer, endOffset)
    editor.chain().setTextSelection({ from, to }).focus().run()
    found.paragraph.scrollIntoView({ block: 'center' })
    return
  }
  if (tries > 0) setTimeout(() => selectBlank(settings, tries - 1), 100)
}

/** What a template has left for staff, below the settings. */
export function BlanksLeft({ count, onFill }: { count: number; onFill: () => void }) {
  return (
    <div className="sticky bottom-0 z-10 mt-auto flex items-center gap-3 border-t border-border bg-surface px-4 py-2 text-sm">
      <p className="min-w-0 flex-1">{m.website_blanks({ count: counted(count) })}</p>
      <Button onClick={onFill}>{m.website_fill_in()}</Button>
    </div>
  )
}
