import { optionValue } from './format'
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

/** The one that a product's card in a list shows, as the API chooses it. */
const colorOption = ({ options }: Choosable) => {
  const color = options.findIndex(({ display }) => display === 'color')
  return color < 0 ? options.findIndex(({ display }) => display === 'image') : color
}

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
export const photoOf = (product: Choosable, choices: Choices) =>
  chosenPhotos(product, choices).at(0) ?? null

const chosenPhotos = ({ variants }: Choosable, choices: Choices) =>
  choices.some((choice) => choice !== undefined)
    ? variants
        .filter(({ optionValues }) =>
          optionValues.every((own, i) => choices[i] === undefined || choices[i] === own),
        )
        .flatMap(({ imageIds }) => imageIds)
    : []

type Pictured = Pick<Product, 'images' | 'options' | 'variants'>

/** Another value of it looks different. Another size doesn't. */
const isLook = ({ display }: Product['options'][number]) =>
  display === 'color' || display === 'image'

/** Only the color that is chosen, without the size. */
const lookOf = ({ options }: Pictured, choices: Choices): Choices =>
  choices.map((choice, index) => (isLook(options[index]) ? choice : undefined))

/** What is chosen of that, such as "màu Đỏ, họa tiết Kẻ ngang". */
export const describeLook = ({ options }: Pick<Product, 'options'>, choices: Choices) =>
  options
    .flatMap((option, index) =>
      isLook(option)
        ? option.values
            .filter(({ name }) => name === choices[index])
            .map(({ label }) => optionValue(option.label, label))
        : [],
    )
    .join(', ')

/** Whether other colors have photos and the chosen one doesn't. */
export const lacksPhotos = (product: Pictured, choices: Choices) => {
  const look = lookOf(product, choices)
  return (
    look.some((choice) => choice !== undefined) &&
    chosenPhotos(product, look).length === 0 &&
    product.variants.some(({ imageIds }) => imageIds.length > 0)
  )
}

/**
 * The photos to look at: of what is chosen first, and none that are only of another color. The ones
 * that belong to no variant, such as a size chart, are for every color. A color without photos has
 * the ones of the others.
 */
export function photosOf(product: Pictured, choices: Choices) {
  const { images, variants } = product
  if (lacksPhotos(product, choices)) return images
  const look = lookOf(product, choices)
  const own = new Set(chosenPhotos(product, look))
  const others = new Set(
    look.some((choice) => choice !== undefined) ? variants.flatMap(({ imageIds }) => imageIds) : [],
  )
  const first = [...new Set(chosenPhotos(product, choices))]
  return [
    ...first.flatMap((id) => images.filter((image) => image.id === id)),
    ...images.filter(({ id }) => !first.includes(id) && (own.has(id) || !others.has(id))),
  ]
}

/** Whether any color has several photos to go through. */
export function hasSeveralPhotos(product: Pictured) {
  const looks = product.options.flatMap((option, index) =>
    isLook(option)
      ? option.values.map(({ name }) =>
          product.options.map((_, i) => (i === index ? name : undefined)),
        )
      : [],
  )
  return looks.length === 0
    ? product.images.length > 1
    : looks.some((choices) => photosOf(product, choices).length > 1)
}
