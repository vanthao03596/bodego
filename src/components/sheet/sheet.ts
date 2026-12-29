import {
  announce,
  byCell,
  byCellRange,
  createCellRange,
  createChange,
  createGridFocus,
  createInlineEdit,
  createUndoStack,
  definePrimitive,
  matchesShortcut,
  selects,
  textToCells,
} from '@ui-sdk/core'
import type { CellRange, ChangeDetails, GridCell } from '@ui-sdk/core'

import { formatCount } from '../../lib/format'
import { t } from '../../lib/text'

/** The texts of a sheet: its rows, and in each one the cells. */
export type Cells = ReadonlyArray<ReadonlyArray<string>>
type SheetReason = 'edit' | 'paste' | 'clear' | 'fill' | 'undo' | 'redo' | 'imperative'

export interface SheetOptions {
  /** Where it starts. Later values are ignored: give the sheet a new `key` to load others. */
  defaultValue: Cells
  /** The columns that can be changed. The others can be selected and copied. */
  editable: ReadonlyArray<boolean>
  readOnly?: boolean
  /** Tidies up what was typed or pasted, such as "150000" to "150.000". */
  format?: (text: string, col: number) => string
  onValueChange?: (value: Cells, details: ChangeDetails<SheetReason>) => void
  /** Something was pasted. `left` counts the rows that didn't fit below. */
  onPaste?: (details: { rows: number; left: number }) => void
}

interface SheetState {
  value: Cells
  active: GridCell | null
  range: CellRange | null
  /** The key of the cell with the input. */
  editing: string | null
  canUndo: boolean
  canRedo: boolean
}

interface CellProps {
  value: string
  row: number
  col: number
}
export const cellKey = (row: number, col: number) => `${row}:${col}`
const cellOf = (key: string): GridCell => {
  const [row, col] = key.split(':').map(Number)
  return { row, col }
}

export const sheet = definePrimitive({
  name: 'sheet',
  options: {
    defaultValue: 'value',
    editable: 'value',
    readOnly: 'boolean',
    format: 'action',
    onValueChange: 'callback',
    onPaste: 'callback',
  },
  state: (options: SheetOptions): SheetState => ({
    value: options.defaultValue,
    active: null,
    range: null,
    editing: null,
    canUndo: false,
    canRedo: false,
  }),
  api: (context) => {
    const { store, options } = context
    const change = createChange(context)
    const history = createUndoStack(store.get().value)
    const rows = () => store.get().value.length
    const cols = () => options().editable.length
    const locked = (col: number) => options().readOnly === true || !options().editable[col]

    // A finger's Enter goes on editing below, so that the keyboard on the screen stays open.
    let tapped = false

    const grid = createGridFocus<SheetState>(context, { key: 'active', rows, cols })
    const range = createCellRange<SheetState>(context, {
      key: 'range',
      grid,
      rows,
      cols,
      message: ({ top, left, bottom, right }) =>
        t('Đã chọn {rows} hàng, {columns} cột', {
          rows: formatCount(bottom - top + 1),
          columns: formatCount(right - left + 1),
        }),
    })

    const show = (value: Cells, reason: SheetReason, event?: Event) => {
      const changed = change('value', value, { reason, event })
      store.set({ canUndo: history.canUndo(), canRedo: history.canRedo() })
      return changed
    }
    /** Writes to the cells that can be changed. One call is one step to undo. */
    const write = (
      edits: ReadonlyArray<GridCell & { text: string }>,
      reason: SheetReason,
      event?: Event,
    ) => {
      const before = store.get().value
      const next = before.map((cells) => [...cells])
      for (const { row, col, text } of edits) {
        if (!locked(col) && next[row]) {
          next[row][col] = options().format?.(text.trim(), col) ?? text.trim()
        }
      }
      if (next.every((cells, row) => cells.every((text, col) => text === before[row][col]))) return
      history.record(next)
      show(next, reason, event)
    }
    /** Every selected cell, with a text made from its place in the selection. */
    const selected = (text: (row: number, col: number) => string) => {
      const bounds = range.bounds(store.get())
      if (!bounds) return []
      const edits = []
      for (let row = bounds.top; row <= bounds.bottom; row++) {
        for (let col = bounds.left; col <= bounds.right; col++) {
          edits.push({ row, col, text: text(row - bounds.top, col - bounds.left) })
        }
      }
      return edits
    }
    const step = (reason: 'undo' | 'redo', event?: Event) => {
      const value = history[reason]()
      if (value) show(value, reason, event)
      else return
      announce(reason === 'undo' ? t('Đã hoàn tác') : t('Đã làm lại'))
    }

    const edit = createInlineEdit<SheetState>(context, {
      key: 'editing',
      value: (key) => {
        const { row, col } = cellOf(key)
        return store.get().value[row][col]
      },
      commit: (key, text, { event }) => {
        write([{ ...cellOf(key), text }], 'edit', event)
        return true
      },
      disabled: (key) => locked(cellOf(key).col),
    })

    return {
      grid,
      range,
      edit,
      locked,
      undo: (event?: Event) => step('undo', event),
      redo: (event?: Event) => step('redo', event),
      /** Writes one cell, counted from zero. */
      setCell: (row: number, col: number, text: string) =>
        write([{ row, col, text }], 'imperative'),
      keydown(event: KeyboardEvent, key: string) {
        if (matchesShortcut(event, 'mod+z')) step('undo', event)
        else if (matchesShortcut(event, 'mod+shift+z') || matchesShortcut(event, 'mod+y')) {
          step('redo', event)
        } else if (matchesShortcut(event, 'mod+d')) {
          const bounds = range.bounds(store.get())
          if (!bounds) return
          const first = store.get().value[bounds.top]
          write(
            selected((_row, col) => first[bounds.left + col]),
            'fill',
            event,
          )
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
          write(
            selected(() => ''),
            'clear',
            event,
          )
        } else {
          if (!edit.keydown(event, key)) range.keydown(event)
          return
        }
        event.preventDefault()
      },
      inputKeydown(event: KeyboardEvent) {
        const from = store.get().editing
        const saved = edit.inputKeydown(event)
        event.stopPropagation()
        if (!from || !saved || (event.key !== 'Enter' && event.key !== 'Tab')) return
        const { row, col } = cellOf(from)
        const back = event.shiftKey ? -1 : 1
        const to = event.key === 'Enter' ? { row: row + back, col } : { row, col: col + back }
        range.select(null)
        if (!grid.focus(to)) grid.focus({ row, col })
        else if (tapped) edit.start(cellKey(to.row, to.col))
      },
      press(event: PointerEvent, cell: GridCell) {
        tapped = event.pointerType === 'touch'
        // A finger scrolls; its tap is a click.
        if (!tapped) range.pointerdown(event, cell)
      },
      tap(event: MouseEvent, cell: GridCell) {
        if (!tapped) return
        range.select(null)
        grid.focus(cell, { reason: 'item-press', event })
        edit.start(cellKey(cell.row, cell.col))
      },
      copy(event: ClipboardEvent) {
        const { value } = store.get()
        event.preventDefault()
        event.clipboardData?.setData(
          'text/plain',
          range.text(store.get(), ({ row, col }) => value[row][col]),
        )
      },
      cut(event: ClipboardEvent) {
        this.copy(event)
        write(
          selected(() => ''),
          'clear',
          event,
        )
      },
      paste(event: ClipboardEvent) {
        const bounds = range.bounds(store.get())
        const pasted = textToCells(event.clipboardData?.getData('text/plain') ?? '')
        // Spreadsheets end what they copy with a new line.
        if (pasted.length > 1 && pasted.at(-1)?.join('') === '') pasted.pop()
        if (!bounds || options().readOnly || pasted.length === 0) return
        event.preventDefault()
        // One value fills the whole selection, as in a spreadsheet.
        if (pasted.length === 1 && pasted[0].length === 1) {
          write(
            selected(() => pasted[0][0]),
            'paste',
            event,
          )
          options().onPaste?.({ rows: bounds.bottom - bounds.top + 1, left: 0 })
          return
        }
        const { top, left } = bounds
        const fits = pasted.slice(0, rows() - top)
        write(
          fits.flatMap((cells, row) =>
            cells
              .slice(0, cols() - left)
              .map((text, col) => ({ row: top + row, col: left + col, text })),
          ),
          'paste',
          event,
        )
        const width = Math.max(...pasted.map((cells) => cells.length))
        range.select({
          anchor: { row: top, col: left },
          end: { row: top + fits.length - 1, col: Math.min(left + width, cols()) - 1 },
        })
        options().onPaste?.({ rows: fits.length, left: pasted.length - fits.length })
      },
    }
  },
  slots: (slot) => ({
    table: slot({
      role: 'grid',
      focus: { none: 'Its cells take focus.' },
      keys: { none: 'The focused cell handles them.' },
      attrs: () => ({ 'aria-multiselectable': 'true' }),
      on: {
        copy: (event, { api, store }) => {
          if (store.get().editing === null) api.copy(event)
        },
        cut: (event, { api, store }) => {
          if (store.get().editing === null) api.cut(event)
        },
        paste: (event, { api, store }) => {
          if (store.get().editing === null) api.paste(event)
        },
      },
    }),
    cell: slot<CellProps, { text: string; editing: boolean }>({
      role: 'gridcell',
      focus: 'roving',
      keys: [
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Home',
        'End',
        'PageUp',
        'PageDown',
      ],
      press: { none: 'Enter and a double click start editing.' },
      props: { value: 'string', row: 'number', col: 'number' },
      selects: selects({ active: byCell, range: byCellRange, editing: ({ key }) => [key, null] }),
      attrs: (state, { props, api }) => ({
        tabindex: api.edit.editing(state) === props.value ? '-1' : api.grid.tabIndex(state, props),
        ...api.range.cellAttrs(state, props),
        'aria-readonly': String(api.locked(props.col)),
        'data-active': api.grid.isActive(state, props) ? '' : undefined,
        'data-editing': api.edit.editing(state) === props.value ? '' : undefined,
      }),
      state: (state, { props, api }) => ({
        text: state.value[props.row]?.[props.col] ?? '',
        editing: api.edit.editing(state) === props.value,
      }),
      on: {
        keydown: (event, { el, api, key }) => {
          if (event.target === el) api.keydown(event, key)
        },
        dblclick: (event, { api, key }) => {
          api.edit.dblclick(event, key)
        },
        pointerdown: (event, { api, props, store }) => {
          if (store.get().editing !== props.value) api.press(event, props)
        },
        click: (event, { api, props, store }) => {
          if (store.get().editing !== props.value) api.tap(event, props)
        },
      },
      bind: (el, { api, props }) => api.range.bind(el, props),
    }),
    input: slot({
      on: {
        keydown: (event, { api }) => api.inputKeydown(event),
        focusout: (event, { api }) => {
          api.edit.end('focus-out', event)
        },
      },
      bind: (el, { api }) => api.edit.bindInput(el as HTMLInputElement),
    }),
    undo: slot({
      attrs: (state) => ({ type: 'button', 'aria-disabled': String(!state.canUndo) }),
      press: ({ api }, event) => api.undo(event),
    }),
    redo: slot({
      attrs: (state) => ({ type: 'button', 'aria-disabled': String(!state.canRedo) }),
      press: ({ api }, event) => api.redo(event),
    }),
  }),
  agent: { actions: ['setCell', 'undo', 'redo'] },
})
