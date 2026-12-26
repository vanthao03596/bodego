import type { ProductForm, VariantForm } from './model'

/*
 * Options (Size: M, L) and variants (M, L) describe each other. Each function
 * here changes an option and brings the variants along. Existing variants keep
 * their id, and with it their stock, whenever they can.
 */

export type Options = ProductForm['options']
export interface OptionState {
  options: Options
  variants: Array<VariantForm>
}

/** A new variant like `source`, except for what belongs to one item only. */
const copy = (source: VariantForm, optionValues: Array<string>): VariantForm => ({
  ...source,
  id: 0,
  sku: '',
  optionValues,
})

const replaceAt = <T>(list: ReadonlyArray<T>, index: number, value: T) =>
  list.map((item, i) => (i === index ? value : item))

/** Every variant so far gets the first value; the other values become new variants. */
export function addOption(state: OptionState, name: string, values: Array<string>): OptionState {
  return {
    options: [...state.options, { name, values }],
    variants: state.variants.flatMap((variant) =>
      values.map((value, index) => {
        const optionValues = [...variant.optionValues, value]
        return index === 0 ? { ...variant, optionValues } : copy(variant, optionValues)
      }),
    ),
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
  }
}

export function renameOption(state: OptionState, index: number, name: string): OptionState {
  return {
    ...state,
    options: replaceAt(state.options, index, { ...state.options[index], name }),
  }
}

/** Adds the new value in every combination that the option's first value has. */
export function addValue(state: OptionState, index: number, value: string): OptionState {
  const option = state.options[index]
  if (option.values.includes(value)) return state
  const like = state.variants.filter(
    (variant) => variant.optionValues[index] === state.variants[0]?.optionValues[index],
  )
  return {
    options: replaceAt(state.options, index, { ...option, values: [...option.values, value] }),
    variants: [
      ...state.variants,
      ...like.map((variant) => copy(variant, replaceAt(variant.optionValues, index, value))),
    ],
  }
}

export function renameValue(state: OptionState, index: number, from: string, to: string) {
  const option = state.options[index]
  if (option.values.includes(to)) return state
  const rename = (value: string) => (value === from ? to : value)
  return {
    options: replaceAt(state.options, index, { ...option, values: option.values.map(rename) }),
    variants: state.variants.map((variant) => ({
      ...variant,
      optionValues: replaceAt(variant.optionValues, index, rename(variant.optionValues[index])),
    })),
  }
}

/** Removes the variants with this value. The last value goes with its option. */
export function removeValue(state: OptionState, index: number, value: string): OptionState {
  const option = state.options[index]
  if (option.values.length === 1) return removeOption(state, index)
  return {
    options: replaceAt(state.options, index, {
      ...option,
      values: option.values.filter((other) => other !== value),
    }),
    variants: state.variants.filter((variant) => variant.optionValues[index] !== value),
  }
}
