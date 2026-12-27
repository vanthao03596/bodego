import { expect, test } from 'vitest'

import { lineChanges, sameQuantities, withAsked } from './line-changes'
import type { Asked } from './line-changes'

/** A shop that answers when the test says so, one request at a time. */
function slowShop() {
  const sent: Array<[line: number, quantity: number]> = []
  const answers: Array<(refusal?: string) => void> = []
  let asked: Asked = new Map()
  let queue: Promise<unknown> = Promise.resolve()
  const changes = lineChanges<string>((now) => (asked = now))
  const change = (line: number, wanted: number) =>
    changes(line, wanted, (quantity) => {
      const step = queue.then(() => {
        sent.push([line, quantity()])
        return new Promise<string | undefined>((resolve) => answers.push(resolve))
      })
      queue = step
      return step
    })
  const pause = () => new Promise((resolve) => setTimeout(resolve))
  return {
    change,
    sent,
    asked: () => Object.fromEntries(asked),
    pause,
    answer: async (refusal?: string) => {
      answers.shift()!(refusal)
      await pause()
    },
    /** What ordering waits for. */
    settled: () => queue,
  }
}

test('shows every tap at once, and sends the first and the last number', async () => {
  const shop = slowShop()
  void shop.change(1, 2)
  expect(shop.asked()).toEqual({ 1: 2 })
  await shop.pause()
  for (const quantity of [3, 4, 5]) {
    void shop.change(1, quantity)
    expect(shop.asked()).toEqual({ 1: quantity })
  }
  await shop.pause()
  expect(shop.sent).toEqual([[1, 2]])
  await shop.answer()
  expect(shop.sent).toEqual([
    [1, 2],
    [1, 5],
  ])
  expect(shop.asked()).toEqual({ 1: 5 })
  await shop.answer()
  expect(shop.asked()).toEqual({})
  expect(shop.sent).toHaveLength(2)
})

test('sends the number that it started with when the customer went back to it', async () => {
  const shop = slowShop()
  void shop.change(1, 2)
  await shop.pause()
  void shop.change(1, 1)
  await shop.answer()
  expect(shop.sent.at(-1)).toEqual([1, 1])
})

test('gives the number back to the shop when it refuses, and says why', async () => {
  const shop = slowShop()
  const answer = shop.change(1, 9)
  await shop.pause()
  await shop.answer('Chỉ còn 3 chiếc.')
  expect(await answer).toBe('Chỉ còn 3 chiếc.')
  expect(shop.asked()).toEqual({})
  // The next tap starts afresh.
  void shop.change(1, 3)
  await shop.pause()
  expect(shop.sent.at(-1)).toEqual([1, 3])
})

test('says nothing about a number that was replaced, and still sends the newer one', async () => {
  const shop = slowShop()
  const first = shop.change(1, 9)
  await shop.pause()
  const second = shop.change(1, 3)
  await shop.answer('Chỉ còn 3 chiếc.')
  expect(await first).toBeUndefined()
  expect(shop.asked()).toEqual({ 1: 3 })
  expect(shop.sent.at(-1)).toEqual([1, 3])
  await shop.answer()
  expect(await second).toBeUndefined()
})

test('every tap that shares a request hears that it was refused', async () => {
  const shop = slowShop()
  void shop.change(1, 2)
  await shop.pause()
  const taps = [shop.change(1, 3), shop.change(1, 4)]
  await shop.answer()
  await shop.answer('Hết hàng.')
  expect(await Promise.all(taps)).toEqual(['Hết hàng.', 'Hết hàng.'])
})

test('taking a line out while a change is on its way comes last, once', async () => {
  const shop = slowShop()
  void shop.change(1, 2)
  await shop.pause()
  void shop.change(1, 3)
  void shop.change(1, 0)
  await shop.answer()
  void shop.change(1, 0)
  await shop.answer()
  expect(shop.sent).toEqual([
    [1, 2],
    [1, 0],
  ])
  expect(shop.asked()).toEqual({})
})

test('two lines go one after the other and keep their own number', async () => {
  const shop = slowShop()
  void shop.change(1, 2)
  const other = shop.change(2, 7)
  await shop.pause()
  void shop.change(1, 3)
  expect(shop.sent).toEqual([[1, 2]])
  await shop.answer()
  expect(shop.asked()).toEqual({ 1: 3, 2: 7 })
  await shop.answer('Chỉ còn 5 chiếc.')
  expect(await other).toBe('Chỉ còn 5 chiếc.')
  expect(shop.asked()).toEqual({ 1: 3 })
  await shop.answer()
  expect(shop.sent).toEqual([
    [1, 2],
    [2, 7],
    [1, 3],
  ])
})

test('what ordering waits for covers a number that has not gone out yet', async () => {
  const shop = slowShop()
  void shop.change(1, 2)
  await shop.pause()
  void shop.change(1, 5)
  let settled = false
  void shop.settled().then(() => (settled = true))
  await shop.answer()
  expect(settled).toBe(false)
  await shop.answer()
  expect(settled).toBe(true)
  expect(shop.sent.at(-1)).toEqual([1, 5])
})

test('sees the difference between what is on screen and what the shop has', () => {
  const lines = [
    { id: 1, quantity: 2 },
    { id: 2, quantity: 1 },
  ]
  const seen = withAsked(
    lines,
    new Map([
      [1, 5],
      [2, 0],
    ]),
  )
  expect(seen).toEqual([{ id: 1, quantity: 5 }])
  expect(sameQuantities(seen, [{ id: 1, quantity: 5 }])).toBe(true)
  expect(sameQuantities(seen, lines)).toBe(false)
  expect(sameQuantities(seen, [{ id: 1, quantity: 2 }])).toBe(false)
  // As many in all, but not of each.
  expect(
    sameQuantities(lines, [
      { id: 1, quantity: 1 },
      { id: 2, quantity: 2 },
    ]),
  ).toBe(false)
})
