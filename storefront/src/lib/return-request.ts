import { m } from '../paraglide/messages'
import type { ReturnReason, ReturnRequest, Returnable } from './shop'

/** What the customer filled in for one product that they got. */
export interface Choice {
  chosen: boolean
  quantity: number
  reason: ReturnReason | null
  /** What they want instead. 0: their money. */
  variantId: number
  note: string
}
/** By `keyOf`. */
export type Choices = Record<string, Choice | undefined>

export interface ChoiceProblems {
  reason?: string
  variantId?: string
}

/** The same product can be in several parcels. */
export const keyOf = ({ parcelId, lineId }: Returnable) => `${parcelId}-${lineId}`

/** With one product there is nothing to choose. */
export function choiceOf(choices: Choices, item: Returnable, only: boolean): Choice {
  const choice = choices[keyOf(item)] ?? {
    chosen: only,
    quantity: 1,
    reason: null,
    variantId: 0,
    note: '',
  }
  // Some of them can have been asked for elsewhere since.
  return { ...choice, quantity: Math.min(choice.quantity, item.quantity) }
}

export function problemsOf(
  { reason, variantId, quantity }: Choice,
  { swaps }: Returnable,
): ChoiceProblems {
  const problems: ChoiceProblems = {
    reason: reason === null ? m.returns_reason_missing() : undefined,
  }
  if (variantId === 0) return problems
  const wanted = swaps.find((swap) => swap.variantId === variantId)
  if (!wanted || wanted.soldOut) problems.variantId = m.returns_swap_gone()
  else if (wanted.left !== null && quantity > wanted.left)
    problems.variantId = m.cart_only_left({ count: wanted.left })
  return problems
}

/** "Đổi sang L (+20.000đ)" */
function swapLabel(
  { title, same, soldOut, difference }: Returnable['swaps'][number],
  formatMoney: (amount: number) => string,
) {
  const sameName = title ? m.returns_swap_same_title({ title }) : m.returns_swap_same()
  const name = same ? sameName : m.returns_swap_for({ title })
  const costs = `${difference > 0 ? '+' : '-'}${formatMoney(Math.abs(difference))}`
  return `${name}${soldOut ? ` (${m.product_sold_out()})` : difference === 0 ? '' : ` (${costs})`}`
}

/** What they can have for it. The value is the variant's ID. */
export const wishes = ({ swaps }: Returnable, formatMoney: (amount: number) => string) => [
  { value: '0', label: m.returns_refund(), disabled: false },
  ...swaps.map((swap) => ({
    value: String(swap.variantId),
    label: swapLabel(swap, formatMoney),
    disabled: swap.soldOut,
  })),
]

/** What to send, or undefined while nothing is chosen or something is wrong. */
export function toItems(
  returnable: ReadonlyArray<Returnable>,
  choices: Choices,
): ReturnRequest['items'] | undefined {
  const items: ReturnRequest['items'] = []
  for (const item of returnable) {
    const choice = choiceOf(choices, item, returnable.length === 1)
    if (!choice.chosen) continue
    const { reason, quantity, variantId, note } = choice
    if (reason === null || problemsOf(choice, item).variantId) return undefined
    const { parcelId, lineId } = item
    items.push({ parcelId, lineId, quantity, reason, variantId, note: note.trim() })
  }
  return items.length > 0 ? items : undefined
}
