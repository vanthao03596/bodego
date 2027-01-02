import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Control, UseFormRegister } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { TextField } from '../../../../components/form-fields'
import { CloseIcon } from '../../../../components/icons'
import { FormNumberInput } from '../../../../components/number-input'
import { propertyLabel } from '../../../../features/orders/draft'
import type { DraftForm, ManualDiscountForm } from '../../../../features/orders/draft'
import type { Draft } from '../../../../features/orders/api'
import type { Quote } from '../../../../features/orders/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { counted } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import { AddManualDiscount, ManualDiscountFields } from './manual-discount'

interface DraftLineProps {
  line: DraftForm['lines'][number]
  /** Not before the first price comes back. */
  price: Quote['lines'][number] | undefined
  /** Of this product in the whole order, which can have it on several lines. */
  wanted: number
  control: Control<DraftForm, unknown, Draft>
  /** Of the line in the form. */
  index: number
  quantityInvalid: boolean
  register: UseFormRegister<DraftForm>
  noteError: string | undefined
  onDiscount: (discount: ManualDiscountForm | null) => void
  onRemove: () => void
}

export function DraftLine({
  line,
  price,
  wanted,
  control,
  index,
  quantityInvalid,
  register,
  noteError,
  onDiscount,
  onRemove,
}: DraftLineProps) {
  const [noting, setNoting] = useState(line.note !== '')
  const item = useRef<HTMLLIElement>(null)
  const shortageId = useId()
  const available = price?.available ?? null
  const note = register(`lines.${index}.note`)
  const discount = {
    control,
    name: `lines.${index}.discount`,
    onChange: onDiscount,
    item: line.label,
  } as const
  const short = available !== null && wanted > available

  const openNote = () => {
    // The button goes away, so the focus has to move before the next key.
    flushSync(() => setNoting(true))
    item.current?.querySelector<HTMLInputElement>(`[name="${note.name}"]`)?.focus()
  }

  return (
    <li ref={item} className="flex flex-wrap items-center gap-3 py-3">
      <Thumbnail imageId={line.imageId} />
      <div className="min-w-24 flex-1">
        <p className="font-medium">{line.label}</p>
        {Object.entries(line.properties ?? {}).map(([name, value]) => (
          <p key={name} className="text-muted-foreground">
            {propertyLabel(name)}: {String(value)}
          </p>
        ))}
        {price && (
          <p className="text-muted-foreground">
            {m.orders_amount_each({ amount: formatMoney(price.unitPrice) })}
            {price.discount > 0 && m.orders_amount_off({ amount: formatMoney(price.discount) })}
            {available !== null && !short && m.left({ count: counted(available) })}
          </p>
        )}
        <p id={shortageId} role="status" className="text-warning">
          {short &&
            (available === 0
              ? m.orders_out_of_stock_sentence()
              : m.orders_not_enough_stock({ count: counted(available) }))}
        </p>
        <div className="flex flex-wrap gap-x-2">
          {!noting && (
            <Button
              variant="ghost"
              size="sm"
              className="flush-l"
              aria-label={m.orders_add_note_for({ name: line.label })}
              onClick={openNote}
            >
              {m.orders_add_note()}
            </Button>
          )}
          <AddManualDiscount {...discount} />
        </div>
      </div>
      <FormNumberInput
        aria-label={m.quantity_of({ name: line.label })}
        aria-describedby={short ? shortageId : undefined}
        invalid={quantityInvalid}
        align="right"
        className="w-20"
        control={control}
        name={`lines.${index}.quantity`}
      />
      <Button
        variant="ghost"
        size="sm"
        aria-label={m.remove_name({ name: line.label })}
        onClick={onRemove}
      >
        <CloseIcon />
      </Button>
      {noting && (
        <TextField
          label={m.orders_note_for({ name: line.label })}
          placeholder={m.orders_for_example()}
          autoComplete="off"
          className="w-full"
          error={noteError}
          {...note}
        />
      )}
      <ManualDiscountFields {...discount} register={register} className="w-full" />
    </li>
  )
}
