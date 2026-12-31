import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Radio, RadioGroup } from '@ui-sdk/react/radio'
import { useId } from 'react'
import type { ReactNode } from 'react'

import { Photo } from '../../../components/photo'
import { Dot } from '../../../components/product-card'
import { Strike } from '../../../components/strike'
import { lettersOf, withinSentence } from '../../../lib/format'
import type { Product } from '../../../lib/shop'
import { canChoose, photoOf } from '../../../lib/variants'
import type { Choices } from '../../../lib/variants'
import { m } from '../../../paraglide/messages'

interface OptionPickerProps {
  product: Pick<Product, 'options' | 'variants'>
  choices: Choices
  index: number
  /** Beside the name of the option, where it moves nothing when it appears. */
  note?: ReactNode
  onPick: (value: string) => void
}

/** Values in words, such as sizes. */
export const textValues = 'grid text-columns gap-2 text-base [--least:3.5rem] [--room:2rem]'

/** Chooses one value, shown the way staff set it up: buttons, colors, photos or a list. */
export function OptionPicker({ product, choices, index, note, onPick }: OptionPickerProps) {
  const id = useId()
  const option = product.options[index]
  const chosen = option.values.find(({ name }) => name === choices[index])
  const available = (value: string) => canChoose(product, choices, index, value)
  const label = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <p id={id}>
        {option.label}
        {chosen && option.display !== 'dropdown' && (
          <>
            : <strong className="font-medium">{chosen.label}</strong>
          </>
        )}
      </p>
      {note}
    </div>
  )

  if (option.display === 'dropdown') {
    return (
      <div className="flex flex-col gap-2">
        {label}
        <Select
          items={option.values.map(({ name, label: text }) => ({ value: name, label: text }))}
          value={chosen?.name ?? null}
          onValueChange={(value) => {
            if (value !== null) onPick(value)
          }}
        >
          <SelectTrigger aria-labelledby={id}>
            <SelectValue placeholder={m.product_choose({ option: withinSentence(option.label) })} />
          </SelectTrigger>
          <SelectContent>
            {option.values.map(({ name, label: text }) => (
              <SelectItem key={name} value={name} disabled={!available(name)}>
                {text}
                {!available(name) && ` (${m.product_sold_out()})`}
                <SelectItemIndicator />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
  }

  const photos = option.values.map(({ name }) =>
    option.display === 'image'
      ? photoOf(
          product,
          product.options.map((_, at) => (at === index ? name : undefined)),
        )
      : null,
  )
  const isColor = option.display === 'color'
  const isImage = photos.some(Boolean)
  return (
    <div className="flex flex-col gap-2">
      {label}
      <RadioGroup
        aria-labelledby={id}
        value={chosen?.name ?? null}
        onValueChange={(value) => {
          if (value !== null) onPick(value)
        }}
        className={
          isColor
            ? '-ml-1.5 flex-row flex-wrap gap-0'
            : isImage
              ? 'flex-row flex-wrap gap-2'
              : textValues
        }
        // A single size isn't as wide as the page.
        style={
          isColor || isImage
            ? undefined
            : { ...lettersOf(option.values, 14), maxWidth: `${option.values.length * 10.5}rem` }
        }
      >
        {option.values.map((value, at) => {
          const sold = !available(value.name)
          const name = sold ? `${value.label}, ${m.product_sold_out()}` : value.label
          if (isColor) {
            return (
              <Radio
                key={value.name}
                value={value.name}
                aria-label={name}
                title={value.label}
                className="group/color h-12 w-auto max-w-full pressable rounded-full border-0 bg-transparent px-1.5 [--pressed:0.92]"
              >
                <span
                  className={`relative flex h-9 min-w-9 items-center overflow-hidden rounded-full outline-2 outline-offset-3 outline-transparent transition-[outline-color] group-data-checked/color:outline-primary ${value.hex ? '' : `border border-foreground/35 px-3.5 text-sm ${sold ? 'text-muted-foreground' : 'text-foreground'}`}`}
                >
                  {value.hex ? (
                    <Dot color={value} className="size-9" />
                  ) : (
                    <span className="truncate">{value.label}</span>
                  )}
                  {sold && <Strike edged={value.hex !== null} className="inset-0" />}
                </span>
              </Radio>
            )
          }
          const photo = photos[at]
          return (
            <Radio
              key={value.name}
              value={value.name}
              aria-label={name}
              title={photo ? value.label : undefined}
              // Sold-out colors and photos can still be looked at. A size has nothing to show.
              disabled={sold && option.display !== 'image'}
              className={`relative pressable overflow-hidden rounded-md border-0 bg-tile leading-tight font-medium text-foreground data-disabled:text-muted-foreground data-disabled:opacity-100 ${
                isImage
                  ? `h-20 outline-2 outline-offset-2 outline-transparent data-checked:outline-primary ${photo ? 'w-16' : 'w-auto max-w-32 min-w-16 px-2 text-sm wrap-anywhere'}`
                  : 'h-auto min-h-control w-auto min-w-0 px-2 py-2 text-base text-balance wrap-anywhere hover:bg-border data-checked:bg-primary data-checked:text-primary-foreground'
              }`}
            >
              {photo ? <Photo id={photo} alt="" size="thumb" /> : value.label}
              {sold && <Strike edged={!!photo} className="inset-0" />}
            </Radio>
          )
        })}
      </RadioGroup>
    </div>
  )
}
