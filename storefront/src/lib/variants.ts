import type { Product, Variant } from './shop'

/** One value per option, in the order of the options. Undefined until the customer chooses. */
export type Choices = ReadonlyArray<string | undefined>

type Choosable = Pick<Product, 'options' | 'variants'>

const inStock = (variant: Variant) => variant.available !== 0

/**
 * Whether a value can still be bought with what is chosen in the options before it. The options
 * after it don't count, or a chosen size would rule out colors that people want to look at.
 */
export const canChoose = (
  { variants }: Choosable,
  choices: Choices,
  option: number,
  value: string,
) =>
  variants.some(
    (variant) =>
      inStock(variant) &&
      variant.optionValues[option] === value &&
      variant.optionValues.every(
        (own, index) => index >= option || choices[index] === undefined || choices[index] === own,
      ),
  )

/** Whether anything can be bought with all that is chosen. */
export const canBuy = ({ variants }: Choosable, choices: Choices) =>
  variants.some(
    (variant) =>
      inStock(variant) &&
      variant.optionValues.every(
        (own, index) => choices[index] === undefined || choices[index] === own,
      ),
  )

/** The one that a product's card in a list shows. */
const colorOption = ({ options }: Choosable) =>
  options.findIndex(({ display }) => display === 'color')

/** Chooses a value, and drops later choices that are sold out with it. */
export function choose(product: Choosable, choices: Choices, option: number, value: string) {
  const next = choices.with(option, value)
  for (let index = option + 1; index < next.length; index++) {
    const chosen = next[index]
    if (chosen !== undefined && !canChoose(product, next, index, chosen)) next[index] = undefined
  }
  return next
}

/** What is chosen on a card: its color, and what has only one value. The card asks for the rest. */
export function cardChoices(product: Choosable, color?: string): Choices {
  const colors = colorOption(product)
  return product.options.map(({ values }, index) => {
    if (index === colors) return color
    return values.length === 1 ? values[0].name : undefined
  })
}

/**
 * What is chosen when the page opens: the variant that a link asked for, or else only what needs no
 * thought. A color shows itself in the photos, but a size has to be the customer's own choice. The
 * color that somebody chose on a card stays, even if it is sold out: they saw that it is.
 */
export function firstChoices(product: Choosable, variantId?: number, color?: string): Choices {
  const colors = colorOption(product)
  const asked = product.variants.find((variant) => variant.id === variantId)
  if (asked && inStock(asked)) return asked.optionValues
  let choices: Choices = product.options.map(() => undefined)
  product.options.forEach((option, index) => {
    const obvious =
      option.values.length === 1 || option.display === 'color' || option.display === 'image'
    if (!obvious) return
    const value =
      option.values.find(({ name }) => index === colors && name === color) ??
      option.values.find(({ name }) => canChoose(product, choices, index, name)) ??
      option.values.at(0)
    if (value) choices = choices.with(index, value.name)
  })
  return choices
}

export const findVariant = ({ variants }: Choosable, choices: Choices) =>
  variants.find((variant) => variant.optionValues.every((own, index) => own === choices[index]))

/** The photo of what is chosen so far. */
export const photoOf = ({ variants }: Choosable, choices: Choices) =>
  variants.find(
    (variant) =>
      variant.imageId &&
      choices.some((choice) => choice !== undefined) &&
      variant.optionValues.every(
        (own, index) => choices[index] === undefined || choices[index] === own,
      ),
  )?.imageId ?? null
