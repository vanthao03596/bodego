import { mount } from '@ui-sdk/core/testing'
import { afterEach, describe, expect, it } from 'vitest'

import { sortable } from './sortable'

const open = (disabled = false) =>
  mount(
    sortable,
    { value: ['a', 'b', 'c'], disabled, label: (key: string) => key.toUpperCase() },
    `<root aria-label="Order">${['a', 'b', 'c']
      .map((key) => `<item value="${key}"><grip value="${key}">Move ${key}</grip></item>`)
      .join('')}</root>`,
  )
let view: ReturnType<typeof open>
afterEach(() => view.unmount())

describe('sortable', () => {
  it('moves an item with the keyboard, and says where it is', async () => {
    view = open()
    await view.keys('Tab', 'Space')
    expect(view.part('grip', 'a')?.getAttribute('aria-pressed')).toBe('true')
    await view.keys('ArrowDown', 'ArrowDown')
    // Nothing is decided before it's dropped.
    expect(view.changes).toHaveLength(0)
    await view.keys('Space')
    await view.settle()
    expect(view.changes.at(-1)).toMatchObject({ key: 'value', value: ['b', 'c', 'a'] })
    expect(view.announced.at(-1)).toBe('Đã đặt A, vị trí 3 trên 3')
  })

  it('puts it back on Escape', async () => {
    view = open()
    await view.keys('Tab', 'Space', 'End', 'Escape')
    await view.settle()
    expect(view.changes).toHaveLength(0)
    expect(view.announced.at(-1)).toBe('Đã hủy, A về vị trí 1 trên 3')
  })

  it('stays as it is when disabled', async () => {
    view = open(true)
    await view.keys('Tab', 'Space', 'ArrowDown', 'Space')
    expect(view.changes).toHaveLength(0)
  })
})
