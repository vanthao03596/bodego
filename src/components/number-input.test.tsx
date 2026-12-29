import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'

import { NumberField } from './number-input'
import type { NumberInputProps } from './number-input'
import { numberOf } from '../lib/numbers'
import { applyRegion, shopRegion } from '../lib/region'

const vietnam = shopRegion().region
afterEach(() => {
  cleanup()
  applyRegion(vietnam)
})

type Options = Pick<NumberInputProps, 'kind' | 'negative' | 'enterSubmits'>

/** The box, and the text its form gets. */
function setup(props: Options = {}, initial = '') {
  const seen = { text: initial, submits: 0, commits: [] as Array<string> }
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
        <NumberField
          label="Box"
          value={value}
          onValueChange={setValue}
          onValueCommit={(text) => seen.commits.push(text)}
          {...props}
        />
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
  [{ kind: 'percent' }, '8.875', '8,88', '8,88'],
  [{ kind: 'rate' }, '8.875', '8,875', '8,875'],
]
test.each(typed)('%o: typing %s shows %s', async (props, keys, shown, text) => {
  const { user, box, seen } = setup(props)
  await user.type(box, keys)
  await user.tab()
  expect(box.value).toBe(shown)
  expect(seen.text).toBe(text)
})

test.each([
  [{ kind: 'money' }, '1.5', '1.5'],
  [{ kind: 'money' }, '199,99', '199.99'],
  [{}, '2.5', '2.5'],
  [{ negative: true }, '-2.5', '-2.5'],
] as Array<[Options, string, string]>)(
  '%o: %s is left for the form to refuse',
  async (props, keys, shown) => {
    const { user, box, seen } = setup(props)
    await user.type(box, keys)
    await user.tab()
    expect([box.value, seen.text]).toEqual([shown, shown])
    expect(box.getAttribute('aria-invalid')).toBe('true')
    await user.type(box, '{Enter}')
    expect([box.value, seen.text, seen.submits]).toEqual([shown, shown, 1])

    // On to a real number, by another digit or two or without the separator.
    await user.clear(box)
    await user.type(box, `${keys.replace(/[.,].*/, '')}.500`)
    await user.tab()
    expect(seen.text.replace('.', '')).toBe(`${keys.replace(/[.,].*/, '')}500`)
    expect(box.getAttribute('aria-invalid')).toBeNull()
  },
)

test('takes a separator back', async () => {
  const { user, box, seen } = setup({ kind: 'money' })
  await user.type(box, '1.5{Backspace}{Backspace}5')
  await user.tab()
  expect([box.value, seen.text]).toEqual(['15', '15'])
})

test.each([
  ['a step', '{ArrowUp}'],
  ['a paste', ''],
])('replaces a misplaced separator with %s', async (_, keys) => {
  const { user, box, seen } = setup({})
  await user.type(box, '2.5')
  if (keys) await user.keyboard(keys)
  else {
    await user.tripleClick(box)
    await user.paste('26')
  }
  await user.tab()
  expect([box.value, seen.text]).toEqual(['26', '26'])
  expect(box.getAttribute('aria-invalid')).toBeNull()
})

test('a formatted number can be changed without minding its separators', async () => {
  const { user, box, seen } = setup({ kind: 'money' }, '150.000')
  await user.type(box, '0')
  await user.tab()
  expect([box.value, seen.text]).toEqual(['1.500.000', '1.500.000'])
  await user.type(box, '{Backspace}{Backspace}')
  await user.tab()
  expect([box.value, seen.text]).toEqual(['15.000', '15.000'])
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
  [{ kind: 'money' }, '199.99', '7'],
  [{}, '1.5', '7'],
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

const singapore = { ...vietnam, currency: 'SGD', currencyDigits: 2, locale: 'en-SG' }
const germany = { ...vietnam, currency: 'EUR', currencyDigits: 2, locale: 'de-DE' }
const sweden = { ...vietnam, currency: 'SEK', currencyDigits: 2, locale: 'sv-SE' }
const switzerland = { ...vietnam, currency: 'CHF', currencyDigits: 2, locale: 'de-CH' }
test.each([
  [singapore, { kind: 'money' }, '1234.5', '1,234.50', 1234.5],
  [singapore, { kind: 'money' }, '1,234', '1,234.00', 1234],
  // Which separator someone is used to doesn't matter: this is no 1250.
  [singapore, { kind: 'money' }, '12,50', '12.50', 12.5],
  [singapore, { kind: 'money' }, '1.234,50', '1,234.50', 1234.5],
  [singapore, { kind: 'money' }, ',5', '0.50', 0.5],
  [singapore, { kind: 'percent' }, '12,5', '12.5', 12.5],
  [singapore, { kind: 'rate' }, '8,875', '8.875', 8.875],
  [singapore, {}, '1200', '1,200', 1200],
  [germany, { kind: 'money' }, '1234,5', '1.234,50', 1234.5],
  [germany, { kind: 'money' }, '12.50', '12,50', 12.5],
  [germany, { kind: 'money' }, '1.234', '1.234,00', 1234],
  [germany, { kind: 'money' }, '1,234.50', '1.234,50', 1234.5],
  [germany, { kind: 'percent' }, '12.5', '12,5', 12.5],
  [sweden, { kind: 'money' }, '1234.5', '1 234,50', 1234.5],
  [sweden, { kind: 'percent' }, '12.5', '12,5', 12.5],
  [sweden, { kind: 'money' }, '19.95', '19,95', 19.95],
  [sweden, {}, '1,200', '1 200', 1200],
  [sweden, {}, '1.200', '1 200', 1200],
  [switzerland, { kind: 'money' }, ',5', '0.50', 0.5],
  [switzerland, { kind: 'money' }, '19,95', '19.95', 19.95],
  [switzerland, { kind: 'money' }, '1 234,50', "1'234.50", 1234.5],
  [switzerland, { kind: 'percent' }, '12,5', '12.5', 12.5],
] as Array<[typeof vietnam, Options, string, string, number]>)(
  '$locale %o: typing %s shows %s',
  async (region, props, keys, shown, number) => {
    applyRegion(region)
    const { user, box, seen } = setup(props)
    await user.type(box, keys)
    expect(numberOf(props.kind ?? 'whole', seen.text)).toBe(number)
    await user.tab()
    expect(box.value.replaceAll(/\s/g, ' ').replaceAll('’', "'")).toBe(shown)
    expect(numberOf(props.kind ?? 'whole', seen.text)).toBe(number)
    expect(box.getAttribute('aria-invalid')).toBeNull()
  },
)

test.each([
  [singapore, { kind: 'money' }, '1.500'],
  [germany, { kind: 'money' }, '1,500'],
  [switzerland, {}, '2,5'],
  [sweden, {}, '2.5'],
] as Array<[typeof vietnam, Options, string]>)(
  '$locale %o: %s is left for the form to refuse',
  async (region, props, keys) => {
    applyRegion(region)
    const { user, box, seen } = setup(props)
    await user.type(box, keys)
    await user.tab()
    expect(numberOf(props.kind ?? 'whole', seen.text)).toBeNull()
    expect(box.value).toBe(keys)
    expect(box.getAttribute('aria-invalid')).toBe('true')
  },
)

test('says how to write an amount, but not while it is typed', async () => {
  applyRegion(germany)
  const { user, box } = setup({ kind: 'money' })
  await user.type(box, '1,500')
  // Another test's message may still be in the live region.
  const problem = () => screen.queryByText(/^Nhập số tiền/, { ignore: '[role=status]' })
  expect(problem()).toBeNull()
  await user.tab()
  expect(problem()?.textContent).toBe('Nhập số tiền, ví dụ 1.234,50.')
  await user.type(box, '.5')
  await user.tab()
  expect(problem()).toBeNull()
  expect(box.value).toBe('1.500,50')
})

test('commits what was meant once, with Enter or when the box is left', async () => {
  applyRegion(switzerland)
  const { user, box, seen } = setup({ kind: 'money' })
  await user.type(box, '19,95')
  await user.tab()
  await user.clear(box)
  await user.type(box, '42,5{Enter}')
  await user.tab()
  await user.clear(box)
  await user.type(box, '7,5')
  await user.tab()
  expect(seen.commits).toEqual(['19.95', '42.50', '7.50'])
  expect(seen.submits).toBe(1)
  await user.clear(box)
  await user.type(box, '1.500{Enter}')
  await user.tab()
  expect(seen.commits).toHaveLength(3)
})

test('has no more digits than the API can count', async () => {
  applyRegion(singapore)
  const { user, box } = setup({ kind: 'money' })
  await user.type(box, '99999999999999')
  await user.tab()
  expect(box.value).toBe('9,999,999,999,999.00')
})

test('pastes amounts with cents, whoever wrote them', async () => {
  applyRegion(germany)
  const { user, box } = setup({ kind: 'money' })
  for (const [copied, shown] of [
    ['1234.5', '1.234,50'],
    ['99', '99,00'],
    ['1,234.50', '1.234,50'],
    ['5,00 €', '5,00'],
    // Another currency isn't the same amount.
    ['$1,234.50', '5,00'],
  ]) {
    await user.tripleClick(box)
    await user.paste(copied)
    expect(box.value).toBe(shown)
  }
})
