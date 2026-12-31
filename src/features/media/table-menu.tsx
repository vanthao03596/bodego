import { useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { ToolbarButton } from '@ui-sdk/react/toolbar'

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from '../../components/menu'
import { m } from '../../lib/text'
import { cn } from '../../lib/utils'
import { TableIcon } from './icons'
import { addBeside, headingsOf, tableIn } from './table-node'

/** Adds a table. Inside of one, it's the menu for its rows and columns. */
export function TableMenu({
  editor,
  iconOnly,
  onMouseDown,
}: {
  editor: Editor
  iconOnly: boolean
  onMouseDown: (event: React.MouseEvent) => void
}) {
  const { inside, row, column } = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      inside: tableIn(current) !== undefined,
      ...headingsOf(current),
    }),
  })
  const run = () => editor.chain().focus()
  const name = inside ? m.edit_table() : m.insert_table()
  const look = iconOnly
    ? { 'aria-label': name, title: name, children: <TableIcon /> }
    : { children: name }
  if (!inside) {
    return (
      <ToolbarButton
        onMouseDown={onMouseDown}
        onClick={() =>
          run()
            // Below what is selected, not in the place of it.
            .setTextSelection(editor.state.selection.to)
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run()
        }
        {...look}
      />
    )
  }
  return (
    <Menu>
      <ToolbarButton
        render={<MenuTrigger variant="ghost" />}
        onMouseDown={onMouseDown}
        // As large as the other tools, so that nothing moves when the cursor enters a table.
        className={cn('h-7 bg-muted px-2.5 pointer-coarse:h-control', iconOnly && 'w-7 px-0')}
        {...look}
      />
      <MenuContent finalFocus={() => editor.view.dom}>
        <MenuItem value="row-above" onSelect={() => addBeside(editor, 'above')}>
          {m.add_row_above()}
        </MenuItem>
        <MenuItem value="row-below" onSelect={() => addBeside(editor, 'below')}>
          {m.add_row_below()}
        </MenuItem>
        <MenuItem value="column-before" onSelect={() => addBeside(editor, 'before')}>
          {m.add_column_before()}
        </MenuItem>
        <MenuItem value="column-after" onSelect={() => addBeside(editor, 'after')}>
          {m.add_column_after()}
        </MenuItem>
        <MenuSeparator />
        <MenuCheckboxItem
          value="row"
          checked={row}
          onCheckedChange={() => editor.commands.toggleHeaderRow()}
        >
          {m.first_row_is_headings()}
          <MenuItemIndicator className="ml-auto" />
        </MenuCheckboxItem>
        <MenuCheckboxItem
          value="column"
          checked={column}
          onCheckedChange={() => editor.commands.toggleHeaderColumn()}
        >
          {m.first_column_is_headings()}
          <MenuItemIndicator className="ml-auto" />
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuItem value="delete-row" onSelect={() => run().deleteRow().run()}>
          {m.delete_row()}
        </MenuItem>
        <MenuItem value="delete-column" onSelect={() => run().deleteColumn().run()}>
          {m.delete_column()}
        </MenuItem>
        <MenuItem
          value="delete-table"
          className="text-danger"
          onSelect={() => run().deleteTable().run()}
        >
          {m.delete_table()}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
