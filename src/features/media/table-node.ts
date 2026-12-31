import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { nextCell, selectionCell, TableMap } from '@tiptap/pm/tables'
import type { Editor } from '@tiptap/react'

/** Images would make their column as wide as they are, and headings belong above a table. */
const cell = {
  content: '(paragraph | list)+',
  addAttributes: () => ({
    colspan: { default: 1 },
    rowspan: { default: 1 },
    // The package goes by it. Here, columns are as wide as what is in them.
    colwidth: { default: null, parseHTML: () => null, rendered: false },
  }),
}

/** Whether the text begins with a table and the cursor is before its first letter. There is nothing above it to click on. */
const isAtStart = ({ state: { doc, selection } }: Editor) =>
  selection.empty &&
  doc.firstChild?.type.name === Table.name &&
  selection.from === Selection.atStart(doc).from

/** The same anywhere in the first line of its first row. */
const isInFirstLine = ({ state: { selection }, view }: Editor) =>
  selection.empty &&
  selection.$from.node(1).type.name === Table.name &&
  [0, 1, 3].every((depth) => selection.$from.index(depth) === 0) &&
  view.endOfTextblock('up')

const goAbove = (editor: Editor) =>
  editor.commands.command(({ tr }) => {
    tr.setSelection(new GapCursor(tr.doc.resolve(0)))
    return true
  })

/** A table the way the API writes it, with rows and cells and nothing else. */
export const tableNodes = [
  Table.extend({
    renderHTML: () => ['table', ['tbody', 0]],
    // One that is wider than the text moves sideways in its box.
    addNodeView: () => () => {
      const dom = document.createElement('div')
      dom.className = 'table-box'
      const contentDOM = document.createElement('tbody')
      dom.appendChild(document.createElement('table')).append(contentDOM)
      return { dom, contentDOM }
    },
    addKeyboardShortcuts() {
      return {
        ...this.parent?.(),
        ArrowUp: ({ editor }) => isInFirstLine(editor) && goAbove(editor),
        ArrowLeft: ({ editor }) => isAtStart(editor) && goAbove(editor),
        // Phones have no arrow keys.
        Enter: ({ editor }) =>
          isAtStart(editor) &&
          editor.commands.insertContentAt(0, { type: 'paragraph' }, { updateSelection: true }),
      }
    },
  }),
  TableRow,
  TableHeader.extend(cell),
  TableCell.extend(cell),
]

/** The table with the cursor, if there is one. */
export function tableIn({ state: { selection } }: Editor) {
  const { $from } = selection
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === Table.name) {
      return { node: $from.node(depth), after: $from.after(depth) }
    }
  }
  return undefined
}

const sides = {
  above: ['addRowBefore', 'vert', -1],
  below: ['addRowAfter', 'vert', 1],
  before: ['addColumnBefore', 'horiz', -1],
  after: ['addColumnAfter', 'horiz', 1],
} as const

/** Adds a row or a column beside the cell with the cursor, which goes on in the new one. */
export const addBeside = (editor: Editor, side: keyof typeof sides) => {
  const [add, axis, direction] = sides[side]
  editor
    .chain()
    .focus()
    [add]()
    .command(({ state, tr }) => {
      const cell = nextCell(selectionCell(state), axis, direction)
      if (cell) tr.setSelection(TextSelection.near(tr.doc.resolve(cell.pos + 1)))
      return true
    })
    .run()
}

/** Whether the first row and the first column are headings. */
export function headingsOf(editor: Editor) {
  const table = tableIn(editor)?.node
  if (!table) return { row: false, column: false }
  const { width, height, map } = TableMap.get(table)
  const are = (cells: Array<number>) =>
    cells.every((at) => table.nodeAt(at)?.type.name === TableHeader.name)
  return {
    row: are(map.slice(0, width)),
    column: are(Array.from({ length: height }, (_, row) => map[row * width])),
  }
}
