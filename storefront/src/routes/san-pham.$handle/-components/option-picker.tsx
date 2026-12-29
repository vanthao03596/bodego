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

import { Photo } from '../../../components/photo'
import { Dot } from '../../../components/product-card'
import { withinSentence } from '../../../lib/format'
import type { Product } from '../../../lib/shop'
import { canChoose, photoOf } from '../../../lib/variants'
import type { Choices } from '../../../lib/variants'
import { m } from '../../../paraglide/messages'

interface OptionPickerProps {
  product: Product
  choices: Choices
  index: number
  onPick: (value: string) => void
}

/** Chooses one value, shown the way staff set it up: buttons, colors, photos or a list. */
export function OptionPicker({ product, choices, index, onPick }: OptionPickerProps) {
  const id = useId()
  const option = product.options[index]
  const chosen = option.values.find(({ name }) => name === choices[index])
  const available = (value: string) => canChoose(product, choices, index, value)
  const label = (
    <p id={id}>
      {option.label}
      {chosen && option.display !== 'dropdown' && (
        <>
          : <strong className="font-semibold">{chosen.label}</strong>
        </>
      )}
    </p>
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

  const isColor = option.display === 'color'
  const isImage = option.display === 'image'
  return (
    <div className="flex flex-col gap-2">
      {label}
      <RadioGroup
        aria-labelledby={id}
        value={chosen?.name ?? null}
        onValueChange={(value) => {
          if (value !== null) onPick(value)
        }}
        className={`flex-row flex-wrap ${isColor ? '-ml-1.5 gap-1' : 'gap-2'}`}
      >
        {option.values.map((value) => {
          const sold = !available(value.name)
          const name = sold ? `${value.label}, ${m.product_sold_out()}` : value.label
          // Sold-out colors can still be looked at. A size has nothing to show.
          const disabled = sold && !isColor && !isImage
          if (isColor) {
            return (
              <Radio
                key={value.name}
                value={value.name}
                aria-label={name}
                title={value.label}
                className="relative size-11 rounded-full border-0 bg-transparent"
              >
                <Dot
                  color={value}
                  className="size-8 outline-2 outline-offset-2 outline-transparent transition-[outline-color] in-data-checked:outline-ink"
                />
                {value.hex === null && (
                  <span aria-hidden="true" className="absolute text-xs text-foreground">
                    {value.label.slice(0, 2)}
                  </span>
                )}
                {sold && <Strike className="inset-1.5 rounded-full" />}
              </Radio>
            )
          }
          return (
            <Radio
              key={value.name}
              value={value.name}
              aria-label={name}
              disabled={disabled}
              className={`relative overflow-hidden rounded-md border-gray-400 bg-background text-base font-semibold text-foreground transition-colors data-disabled:border-border data-disabled:text-gray-500 data-disabled:opacity-100 ${
                isImage
                  ? 'h-20 w-16 bg-tile data-checked:border-2 data-checked:border-ink'
                  : 'h-control w-auto min-w-14 px-4 hover:border-ink data-checked:border-ink data-checked:bg-ink data-checked:text-white'
              }`}
            >
              {isImage ? (
                <Photo
                  id={photoOf(
                    product,
                    product.options.map((_, at) => (at === index ? value.name : undefined)),
                  )}
                  alt=""
                />
              ) : (
                value.label
              )}
              {sold && <Strike className="inset-0" />}
            </Radio>
          )
        })}
      </RadioGroup>
    </div>
  )
}

/** A line across what is sold out. */
const Strike = ({ className }: { className: string }) => (
  <span
    aria-hidden="true"
    className={`absolute bg-[linear-gradient(to_top_right,transparent_calc(50%-1px),var(--color-gray-400)_calc(50%-1px),var(--color-gray-400)_calc(50%+1px),transparent_calc(50%+1px))] ${className}`}
  />
)
