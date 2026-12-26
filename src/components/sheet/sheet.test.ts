import { mount } from '@ui-sdk/core/testing'
import { afterEach, describe, expect, it } from 'vitest'

import { sheet } from './sheet'
import type { SheetOptions } from './sheet'

let view: ReturnType<typeof open>
afterEach(() => view.unmount())

/** Three rows with a name that's fixed and two columns to fill in. */
const open = (options: Partial<SheetOptions> = {}) =>
  mount(
    sheet,
    {
      defaultValue: [
        ['A', '1', '10'],
        ['B', '2', '20'],
        ['C', '3', '30'],
      ],
      editable: [false, true, true],
      ...options,
    },
    `<table aria-label="Prices">${[0, 1, 2]
      .map((row) =>
        [0, 1, 2]
          .map((col) => `<cell value="${row}:${col}" row="${row}" col="${col}">x</cell>`)
          .join(''),
      )
      .join('')}</table><undo>Undo</undo><redo>Redo</redo>`,
  )
const cell = (key: string) => view.part('cell', key)
const clipboard = (type: 'copy' | 'cut' | 'paste', text = '') => {
  let copied = text
  const event = new ClipboardEvent(type, { bubbles: true, cancelable: true })
  Object.assign(event, {
    clipboardData: {
      getData: () => copied,
      setData: (_type: string, next: string) => void (copied = next),
    },
  })
  document.activeElement?.dispatchEvent(event)
  return copied
}
const column = (col: number) => view.state.value.map((cells) => cells.at(col))

describe('sheet', () => {
  it('moves with the arrows and has one tab stop', async () => {
    view = open()
    await view.keys('Tab', 'ArrowRight', 'ArrowDown')
    expect(document.activeElement).toBe(cell('1:1'))
    await view.keys('ArrowUp', 'ArrowLeft')
    expect(document.activeElement).toBe(cell('0:0'))
    expect(document.querySelectorAll('[role=gridcell][tabindex="0"]')).toHaveLength(1)
    expect(cell('0:0')?.getAttribute('aria-readonly')).toBe('true')
    expect(cell('0:1')?.getAttribute('aria-readonly')).toBe('false')
  })

  it('pastes a block, leaves out what does not fit, and undoes it in one step', async () => {
    const pastes: Array<unknown> = []
    view = open({
      onPaste: (details) => pastes.push(details),
      format: (text) => text.replace('.00', ''),
    })
    await view.keys('Tab', 'ArrowDown')
    clipboard('paste', 'x\t7.00\t70\r\ny\t8\t80\r\nz\t9\t90\r\n')
    expect(view.state.value).toEqual([
      ['A', '1', '10'],
      ['B', '7', '70'],
      ['C', '8', '80'],
    ])
    expect(pastes).toEqual([{ rows: 2, left: 1 }])
    expect(view.changes.at(-1)).toMatchObject({ key: 'value', reason: 'paste' })
    await view.keys('Control+z')
    expect(column(1)).toEqual(['1', '2', '3'])
    expect(view.part('undo')?.getAttribute('aria-disabled')).toBe('true')
    await view.keys('Control+y')
    expect(column(1)).toEqual(['1', '7', '8'])
  })

  it('fills, copies and clears the selected cells', async () => {
    view = open()
    await view.keys('Tab', 'ArrowRight', 'Shift+ArrowDown', 'Shift+ArrowDown')
    expect(cell('2:1')?.getAttribute('aria-selected')).toBe('true')
    expect(clipboard('copy').split(/\r?\n/)).toEqual(['1', '2', '3'])
    clipboard('paste', '5')
    expect(column(1)).toEqual(['5', '5', '5'])
    await view.keys('Delete')
    expect(column(1)).toEqual(['', '', ''])
    expect(column(2)).toEqual(['10', '20', '30'])
    await view.keys('Control+z', 'Control+z', 'Control+d')
    expect(column(1)).toEqual(['1', '1', '1'])
  })

  it('changes nothing when it is read only', async () => {
    view = open({ readOnly: true })
    await view.keys('Tab', 'ArrowRight', 'Delete', 'Enter')
    clipboard('paste', '5')
    expect(view.state.editing).toBeNull()
    expect(column(1)).toEqual(['1', '2', '3'])
  })
})
