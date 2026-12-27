import type { CartLine } from './shop'

/** Sends a change when it's its turn. Reads the quantity only then. */
type Send<Refusal> = (quantity: () => number) => Promise<Refusal | undefined>

/** How many the customer tapped, by line, until the shop has answered. 0 takes the line out. */
export type Asked = ReadonlyMap<number, number>

interface Change<Refusal> {
  quantity: number
  /** On its way: a newer number needs another request. */
  sent: boolean
  answer: Promise<Refusal | undefined>
}

/**
 * Takes taps on + and - as fast as they come. The first one goes out at once. While it is on its
 * way only the last number is kept, and that is what goes out next.
 *
 * `show` gets what is not answered yet.
 */
export function lineChanges<Refusal>(show: (asked: Asked) => void) {
  const last = new Map<number, Change<Refusal>>()
  const tell = () => show(new Map([...last].map(([line, { quantity }]) => [line, quantity])))

  /** Answers with why the shop refused, unless the customer has asked for another number since. */
  return (line: number, quantity: number, send: Send<Refusal>): Promise<Refusal | undefined> => {
    const before = last.get(line)
    if (before && (!before.sent || before.quantity === quantity)) {
      before.quantity = quantity
      tell()
      return before.answer
    }
    const change = { quantity, sent: false } as Change<Refusal>
    last.set(line, change)
    tell()
    const turn = () => {
      change.sent = true
      return change.quantity
    }
    change.answer = send(turn).then((refusal) => {
      if (last.get(line) !== change) return undefined
      last.delete(line)
      tell()
      return refusal
    })
    return change.answer
  }
}

type Counted = Pick<CartLine, 'id' | 'quantity'>

/** The lines as the customer sees them: with what they tapped, and without what they took out. */
export const withAsked = <Line extends Counted>(lines: Array<Line>, asked: Asked): Array<Line> =>
  lines
    .map((line) => ({ ...line, quantity: asked.get(line.id) ?? line.quantity }))
    .filter((line) => line.quantity > 0)

/** Whether the same products are in both, as many of each. */
export const sameQuantities = (a: Array<Counted>, b: Array<Counted>) =>
  a.length === b.length &&
  a.every((line) => b.some((other) => other.id === line.id && other.quantity === line.quantity))
