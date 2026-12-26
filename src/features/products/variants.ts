import type { OptionDisplay, ProductForm, VariantForm } from './model'

/*
 * Options (Size: M, L) and variants (M, L) describe each other. Each function
 * here changes an option and brings the variants along. Existing variants keep
 * their id, and with it their stock, whenever they can.
 */

export type Options = ProductForm['options']
export interface OptionState {
  options: Options
  variants: Array<VariantForm>
  /** Taken out since the last save. One that comes back is the same variant, with its stock. */
  removed: Array<VariantForm>
}

/** The most variants that the API takes. */
export const MAX_VARIANTS = 500

/** Tells the variants of a product apart, also before they're saved. */
export const keyOf = (optionValues: ReadonlyArray<string>) => JSON.stringify(optionValues)

/** A new variant like `source`, except for what belongs to one item only. */
const copy = (source: VariantForm, optionValues: Array<string>): VariantForm => ({
  ...source,
  id: 0,
  sku: '',
  optionValues,
})

/**
 * The image that all variants like the new one have, if it's clear that the new value has
 * nothing to do with it: a new size looks the same, a new color doesn't.
 */
function imageFor(
  variants: ReadonlyArray<VariantForm>,
  optionValues: ReadonlyArray<string>,
  index: number,
) {
  const like = variants.filter((variant) =>
    variant.optionValues.every((value, i) => i === index || value === optionValues[i]),
  )
  const same = like.length > 1 && like.every(({ imageId }) => imageId === like[0].imageId)
  return same ? like[0].imageId : null
}

const replaceAt = <T>(list: ReadonlyArray<T>, index: number, value: T) =>
  list.map((item, i) => (i === index ? value : item))

/** In the order of the values: all of the first one, then all of the second. */
function sorted(options: Options, variants: ReadonlyArray<VariantForm>) {
  const places = options.map(({ values }) => new Map(values.map((value, place) => [value, place])))
  const placeOf = ({ optionValues }: VariantForm, index: number) =>
    places[index].get(optionValues[index]) ?? 0
  return variants.toSorted((a, b) => {
    const index = options.findIndex((_, i) => placeOf(a, i) !== placeOf(b, i))
    return index === -1 ? 0 : placeOf(a, index) - placeOf(b, index)
  })
}

/** How an option with this name usually shows. */
const displayFor = (name: string): OptionDisplay =>
  /^(màu( sắc)?|colou?r)$/i.test(name.trim().normalize('NFC')) ? 'color' : 'buttons'

/** Every variant so far gets the first value; the other values become new variants. */
export function addOption(state: OptionState, name: string, values: Array<string>): OptionState {
  return {
    options: [...state.options, { name, display: displayFor(name), values }],
    variants: state.variants.flatMap((variant) =>
      values.map((value, index) => {
        const optionValues = [...variant.optionValues, value]
        return index === 0 ? { ...variant, optionValues } : copy(variant, optionValues)
      }),
    ),
    removed: state.removed.map((variant) => ({
      ...variant,
      optionValues: [...variant.optionValues, values[0]],
    })),
  }
}

/** Variants that only differed in this option become one: the first of them stays. */
export function removeOption(state: OptionState, index: number): OptionState {
  const seen = new Set<string>()
  return {
    options: state.options.toSpliced(index, 1),
    variants: state.variants.flatMap((variant) => {
      const optionValues = variant.optionValues.toSpliced(index, 1)
      const key = JSON.stringify(optionValues)
      if (seen.has(key)) return []
      seen.add(key)
      return [{ ...variant, optionValues }]
    }),
    removed: state.removed.map((variant) => ({
      ...variant,
      optionValues: variant.optionValues.toSpliced(index, 1),
    })),
  }
}

export function renameOption(state: OptionState, index: number, name: string): OptionState {
  return {
    ...state,
    options: replaceAt(state.options, index, { ...state.options[index], name }),
  }
}

export function showOptionAs(
  state: OptionState,
  index: number,
  display: OptionDisplay,
): OptionState {
  return {
    ...state,
    options: replaceAt(state.options, index, { ...state.options[index], display }),
  }
}

/**
 * Adds the new value in every combination that the option's first value has. A value
 * that was just removed comes back as it was.
 */
export function addValue(state: OptionState, index: number, value: string): OptionState {
  const option = state.options[index]
  if (option.values.includes(value)) return state
  const options = replaceAt(state.options, index, { ...option, values: [...option.values, value] })
  const back = state.removed.filter(
    ({ optionValues }) =>
      optionValues[index] === value &&
      optionValues.every((other, i) => options[i].values.includes(other)),
  )
  const like = state.variants.filter(
    (variant) => variant.optionValues[index] === state.variants[0]?.optionValues[index],
  )
  const added =
    back.length > 0
      ? back
      : like.map((variant) => {
          const optionValues = replaceAt(variant.optionValues, index, value)
          const imageId = imageFor(state.variants, optionValues, index)
          return { ...copy(variant, optionValues), imageId }
        })
  return {
    options,
    variants: sorted(options, [...state.variants, ...added]),
    removed: state.removed.filter((variant) => !back.includes(variant)),
  }
}

export function renameValue(state: OptionState, index: number, from: string, to: string) {
  const option = state.options[index]
  if (option.values.includes(to)) return state
  const rename = (value: string) => (value === from ? to : value)
  const renamed = (variant: VariantForm) => ({
    ...variant,
    optionValues: replaceAt(variant.optionValues, index, rename(variant.optionValues[index])),
  })
  return {
    options: replaceAt(state.options, index, { ...option, values: option.values.map(rename) }),
    variants: state.variants.map(renamed),
    // One with the new name already is another variant, which can't come back anymore.
    removed: state.removed.filter(({ optionValues }) => optionValues[index] !== to).map(renamed),
  }
}

/** Removes the variants with this value. The last value goes with its option. */
export function removeValue(state: OptionState, index: number, value: string): OptionState {
  const option = state.options[index]
  if (option.values.length === 1) return removeOption(state, index)
  return removeVariants(
    {
      ...state,
      options: replaceAt(state.options, index, {
        ...option,
        values: option.values.filter((other) => other !== value),
      }),
    },
    ({ optionValues }) => optionValues[index] === value,
  )
}

/** Puts the options in the order of `order`, which holds where each one was. */
export function reorderOptions(state: OptionState, order: ReadonlyArray<number>): OptionState {
  const reordered = (variant: VariantForm) => ({
    ...variant,
    optionValues: order.map((from) => variant.optionValues[from]),
  })
  const options = order.map((from) => state.options[from])
  return {
    options,
    variants: sorted(options, state.variants.map(reordered)),
    removed: state.removed.map(reordered),
  }
}

export function reorderValues(state: OptionState, index: number, values: Array<string>) {
  const options = replaceAt(state.options, index, { ...state.options[index], values })
  return { ...state, options, variants: sorted(options, state.variants) }
}

export function removeVariants(
  state: OptionState,
  matches: (variant: VariantForm) => boolean,
): OptionState {
  return {
    ...state,
    variants: state.variants.filter((variant) => !matches(variant)),
    removed: [...state.removed, ...state.variants.filter(matches)],
  }
}

/** The combinations of values that have no variant. */
export function missingCombinations({
  options,
  variants,
}: Pick<OptionState, 'options'> & {
  variants: ReadonlyArray<Pick<VariantForm, 'optionValues'>>
}): Array<Array<string>> {
  const total = options.reduce((count, { values }) => count * values.length, 1)
  // Far more than a product can have, so nobody wants to fill them in.
  if (options.length === 0 || total > 10 * MAX_VARIANTS) return []
  const taken = new Set(variants.map(({ optionValues }) => keyOf(optionValues)))
  return options
    .reduce<Array<Array<string>>>(
      (rows, { values }) => rows.flatMap((row) => values.map((value) => [...row, value])),
      [[]],
    )
    .filter((optionValues) => !taken.has(keyOf(optionValues)))
}

/** Adds variants for these combinations. New ones are like another with the same first value. */
export function restoreVariants(
  state: OptionState,
  combinations: ReadonlyArray<Array<string>>,
): OptionState {
  const removed = new Map(
    state.removed.map((variant) => [keyOf(variant.optionValues), variant] as const),
  )
  const added = combinations.flatMap((optionValues) => {
    const same = removed.get(keyOf(optionValues))
    if (same) return [same]
    const like =
      state.variants.find((variant) => variant.optionValues[0] === optionValues[0]) ??
      state.variants[0] ??
      state.removed[0]
    if (!like) return []
    // The option that leaves the other one alone, if any, says what it looks like.
    const imageId =
      state.options
        .map((_, index) => imageFor(state.variants, optionValues, index))
        .find((id) => id !== null) ?? null
    return [{ ...copy(like, optionValues), imageId }]
  })
  return {
    ...state,
    variants: sorted(state.options, [...state.variants, ...added]),
    removed: state.removed.filter((variant) => !added.includes(variant)),
  }
}
