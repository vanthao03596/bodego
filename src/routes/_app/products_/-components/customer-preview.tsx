import { Radio, RadioGroup } from '@ui-sdk/react/radio'
import { useId, useState } from 'react'
import { useWatch } from 'react-hook-form'

import { SelectField } from '../../../../components/form-fields'
import { useColorOf } from '../../../../features/colors/api'
import { Swatch } from '../../../../features/colors/swatch'
import { imageUrl } from '../../../../features/products/model'
import type { ProductImage, VariantForm } from '../../../../features/products/model'
import type { Options } from '../../../../features/products/variants'
import { formatMoney, parseMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import type { FormControl } from './variant-table'
import { m } from '../../../../lib/text'

/** What a customer would choose from, to try out. Nothing chosen here is saved. */
export function CustomerPreview({
  control,
  options,
  images,
}: {
  control: FormControl
  options: Options
  images: ReadonlyArray<ProductImage>
}) {
  const id = useId()
  const [title, variants] = useWatch({ control, name: ['title', 'variants'] })
  const [picked, setPicked] = useState<ReadonlyArray<string>>([])

  // Values are renamed and removed while this is on screen.
  const start = variants[0]?.optionValues ?? []
  const chosen = options.map(({ values }, index) =>
    values.includes(picked[index]) ? picked[index] : (start[index] ?? values[0]),
  )
  const find = (wanted: ReadonlyArray<string>) =>
    variants.find(({ optionValues }) => wanted.every((value, i) => optionValues[i] === value))
  const variant = find(chosen)
  // One that was taken out of the product is gone here too.
  const imageOf = (one?: VariantForm) =>
    one?.imageIds.map((id) => images.find((image) => image.id === id)).find(Boolean)
  const image = imageOf(variant) ?? images[0]
  const price = variant ? parseMoney(variant.price) : Number.NaN

  return (
    <section
      aria-labelledby={id}
      className="grid content-start gap-3 rounded-md border border-border bg-canvas p-3"
    >
      <h3 id={id} className="text-xs font-medium text-muted-foreground">
        {m.products_customers_will_see()}
      </h3>
      <div className="flex items-center gap-3">
        {image ? (
          <img
            src={imageUrl(image.id)}
            alt=""
            className="size-16 shrink-0 rounded-md border border-border object-cover"
          />
        ) : (
          <span className="size-16 shrink-0 rounded-md bg-muted" />
        )}
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{title || m.product()}</p>
          <p role="status" className="text-muted-foreground">
            {!variant
              ? m.products_doesnt_sell_this_one()
              : Number.isNaN(price)
                ? m.products_no_price_yet()
                : formatMoney(price)}
          </p>
        </div>
      </div>
      {options.map((option, index) => (
        <Choice
          // Options have no id, and two can have the same name for a moment.
          key={index}
          option={option}
          value={chosen[index]}
          onValueChange={(value) => setPicked(chosen.with(index, value))}
          sold={(value) => find(chosen.with(index, value)) !== undefined}
          imageOf={(value) =>
            variants
              .filter(({ optionValues }) => optionValues[index] === value)
              .map(imageOf)
              .find(Boolean)
          }
        />
      ))}
    </section>
  )
}

/** Over ui-sdk's small round radio: here the whole value is the button. */
const radio =
  'text-sm text-foreground data-checked:border-primary data-checked:outline-2 data-checked:outline-primary'
const shapes = {
  text: 'h-9 w-auto min-w-9 rounded-md px-2.5 pointer-coarse:h-touch pointer-coarse:min-w-touch',
  color: 'size-9 rounded-full p-0.5 pointer-coarse:size-touch',
  image: 'size-12 overflow-hidden rounded-md',
}

function Choice({
  option: { name, display, values },
  value,
  onValueChange,
  sold,
  imageOf,
}: {
  option: Options[number]
  value: string
  onValueChange: (value: string) => void
  /** Whether there's a variant with this value and the others that are chosen. */
  sold: (value: string) => boolean
  imageOf: (value: string) => ProductImage | undefined
}) {
  const id = useId()
  const colorOf = useColorOf()
  if (display === 'dropdown') {
    return (
      <SelectField
        label={name}
        options={values.map((one) => ({
          value: one,
          label: sold(one) ? one : m.products_not_sold({ name: one }),
        }))}
        value={value}
        onValueChange={onValueChange}
      />
    )
  }
  return (
    <div className="grid gap-1.5 text-sm">
      <span id={id}>
        <span className="font-medium">{name}</span>
        {display !== 'buttons' && <span className="text-muted-foreground">: {value}</span>}
      </span>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onValueChange(next)
        }}
        className="flex flex-row flex-wrap gap-2"
      >
        {values.map((one) => {
          const color = display === 'color' ? colorOf(one) : null
          const image = display === 'image' ? imageOf(one) : undefined
          const missing = !sold(one)
          return (
            <Radio
              key={one}
              value={one}
              aria-label={missing ? m.products_name_not_sold({ name: one }) : one}
              title={one}
              className={cn(
                radio,
                shapes[color ? 'color' : image ? 'image' : 'text'],
                missing && 'border-dashed text-muted-foreground line-through',
                missing && (color || image) && 'opacity-40',
              )}
            >
              {color ? (
                <Swatch color={color} className="size-full" />
              ) : image ? (
                <img src={imageUrl(image.id)} alt="" className="size-full object-cover" />
              ) : (
                <span className="truncate">{one}</span>
              )}
            </Radio>
          )
        })}
      </RadioGroup>
    </div>
  )
}
