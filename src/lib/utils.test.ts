import { describe, expect, it } from 'vitest'

import { initials } from './utils'

describe('initials', () => {
  it.each([
    ['Đặng Dũng', 'ĐD'],
    ['Nguyễn Hoàng Phương Linh', 'NH'],
    ['vy', 'V'],
    ['  Lê  An ', 'LA'],
    // Not half of the emoji.
    ['🦊 Shop Cáo', '🦊S'],
    ['', ''],
  ])('%s', (name, expected) => {
    expect(initials(name)).toBe(expected)
  })
})
