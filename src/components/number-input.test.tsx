import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'

import { NumberField } from './number-input'
import type { NumberInputProps } from './number-input'

afterEach(cleanup)

type Options = Pick<NumberInputProps, 'kind' | 'negative' | 'enterSubmits'>

/** The box, and the text its form gets. */
function setup(props: Options = {}, initial = '') {
  const seen = { text: initial, submits: 0 }
  function Form() {
    const [value, setValue] = useState(initial)
    seen.text = value
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault()
          seen.submits++
        }}
      >
        <NumberField label="Box" value={value} onValueChange={setValue} {...props} />
      </form>
    )
  }
  render(<Form />)
  return { user: userEvent.setup(), box: screen.getByLabelText<HTMLInputElement>('Box'), seen }
}

const typed: Array<[Options, string, string, string]> = [
  [{ kind: 'money' }, '150000', '150.000', '150.000'],
  [{ kind: 'money' }, '150.000', '150.000', '150.000'],
  // A comma is the decimal separator in Vietnamese: this isn't 150.
  [{ kind: 'money' }, '150,000', '150.000', '150.000'],
  [{ kind: 'money' }, '1,500,000', '1.500.000', '1.500.000'],
  [{}, '1200', '1.200', '1200'],
  [{}, 'ten', '', ''],
  [{ negative: true }, '-3', '-3', '-3'],
  [{ kind: 'percent' }, '12,5', '12,5', '12,5'],
  // A dot groups thousands in Vietnamese: this isn't 125.
  [{ kind: 'percent' }, '12.5', '12,5', '12,5'],
  [{ kind: 'percent', negative: true }, '-12.5', '-12,5', '-12,5'],
]
test.each(typed)('%o: typing %s shows %s', async (props, keys, shown, text) => {
  const { user, box, seen } = setup(props)
  await user.type(box, keys)
  await user.tab()
  expect(box.value).toBe(shown)
  expect(seen.text).toBe(text)
})

const pasted: Array<[Options, string, string]> = [
  [{ kind: 'money' }, '150000.00', '150.000'],
  [{ kind: 'money' }, '1,500,000', '1.500.000'],
  [{ kind: 'money' }, ' 150.000 ₫\n', '150.000'],
  [{}, '1,200', '1.200'],
  [{ kind: 'percent' }, '12.5%', '12,5'],
  [{ negative: true }, '-3', '-3'],
  // Not a number for this box: what was there stays.
  [{ kind: 'money' }, 'free', '7'],
  [{}, '-3', '7'],
]
test.each(pasted)('%o: pasting %s shows %s', async (props, copied, shown) => {
  const { user, box, seen } = setup(props, '7')
  await user.tripleClick(box)
  await user.paste(copied)
  expect(box.value).toBe(shown)
  expect(seen.text).toBe(props.kind || shown.includes('-') ? shown : shown.replace('.', ''))
})

test('keeps the caret when it corrects a separator', async () => {
  const { user, box } = setup({ kind: 'percent' }, '125')
  await user.type(box, '.', { initialSelectionStart: 2, initialSelectionEnd: 2 })
  expect([box.value, box.selectionStart]).toEqual(['12,5', 3])
})

test('Enter submits the form, unless it only commits', async () => {
  const first = setup()
  await first.user.type(first.box, '5{Enter}')
  expect(first.seen.submits).toBe(1)
  cleanup()
  const second = setup({ enterSubmits: false })
  await second.user.type(second.box, '5{Enter}')
  expect(second.seen.submits).toBe(0)
})
