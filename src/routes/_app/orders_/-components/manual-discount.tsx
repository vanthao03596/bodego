import { flushSync } from 'react-dom'
import { useWatch } from 'react-hook-form'
import type { Control, UseFormRegister } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ChoiceField, TextField } from '../../../../components/form-fields'
import { FormNumberField } from '../../../../components/number-input'
import { valueTypeLabels, valueTypes } from '../../../../features/discounts/model'
import type { Draft } from '../../../../features/orders/api'
import { blankManualDiscount } from '../../../../features/orders/draft'
import type { DraftForm, ManualDiscountForm } from '../../../../features/orders/draft'
import { useCan } from '../../../../lib/auth/auth'
import { formatMoney, parseMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import { cn } from '../../../../lib/utils'

interface ManualDiscountProps {
  control: Control<DraftForm, unknown, Draft>
  register: UseFormRegister<DraftForm>
  name: 'discount' | `lines.${number}.discount`
  onChange: (discount: ManualDiscountForm | null) => void
  /** What the line is called. Without it, the money is off the whole order. */
  item?: string
  className?: string
}

/** The button that was pressed goes away, so the focus has to move before the next key. */
function changeAndFocus(button: HTMLElement, change: () => void, next: string) {
  const form = button.closest('form')
  flushSync(change)
  form?.querySelector<HTMLElement>(next)?.focus()
}

/** Opens the fields of a discount that isn't there yet. Nothing for who may not give one. */
export function AddManualDiscount({
  control,
  name,
  onChange,
  item,
}: Omit<ManualDiscountProps, 'register' | 'className'>) {
  const discount = useWatch({ control, name })
  const can = useCan('orders.discount')
  if (discount || !can) return null
  return (
    <Button
      variant="ghost"
      size="sm"
      className="flush-l justify-self-start"
      aria-label={item && m.orders_take_money_off_name({ name: item })}
      data-discount={name}
      onClick={({ currentTarget }) =>
        changeAndFocus(
          currentTarget,
          () => onChange(blankManualDiscount()),
          `[data-discount="${name}"] input`,
        )
      }
    >
      {item ? m.orders_take_money_off() : m.orders_take_money_off_order()}
    </Button>
  )
}

/** Money off one line or the whole order, which staff decide on while they enter it. */
export function ManualDiscountFields({
  control,
  register,
  name,
  onChange,
  item,
  className,
}: ManualDiscountProps) {
  const discount = useWatch({ control, name })
  const can = useCan('orders.discount')
  if (!discount) return null
  const { type, value, reason } = discount
  const remove = (
    <Button
      variant="ghost"
      size="sm"
      className="flush-l"
      aria-label={item && m.orders_stop_taking_money_off_name({ name: item })}
      onClick={({ currentTarget }) =>
        changeAndFocus(currentTarget, () => onChange(null), `button[data-discount="${name}"]`)
      }
    >
      {m.orders_stop_taking_money_off()}
    </Button>
  )

  // Someone else gave it. Who may not can only take it away.
  if (!can) {
    const amount = type === 'percentage' ? `${value}%` : formatMoney(parseMoney(value))
    return (
      <div className={cn('text-sm', className)}>
        <p>
          {item && type === 'fixed'
            ? m.orders_taken_off_each({ amount })
            : m.orders_taken_off({ amount })}
          {reason && `: ${reason}`}
        </p>
        {remove}
      </div>
    )
  }
  return (
    <div
      role="group"
      aria-label={
        item ? m.orders_take_money_off_name({ name: item }) : m.orders_take_money_off_order()
      }
      data-discount={name}
      className={cn('space-y-2', className)}
    >
      <div className={cn('grid grid-cols-2 gap-x-3 gap-y-4', item && 'sm:grid-cols-[1fr_1fr_2fr]')}>
        <FormNumberField
          key={type}
          label={
            type === 'percentage'
              ? m.orders_percentage_to_take_off()
              : item
                ? m.orders_amount_to_take_off_each()
                : m.orders_amount_to_take_off()
          }
          control={control}
          name={`${name}.value`}
          kind={type === 'percentage' ? 'percent' : 'money'}
          hint={!item && type === 'percentage' ? m.orders_taken_off_after_discounts() : undefined}
        />
        <ChoiceField
          label={m.orders_take_off_by()}
          options={valueTypes}
          labels={valueTypeLabels}
          value={type}
          // An amount is never meant as a percentage too.
          onValueChange={(next) => next && onChange({ type: next, value: '', reason })}
        />
        <TextField
          label={m.orders_reason_for_money_off()}
          hint={m.orders_only_staff_see_reason()}
          autoComplete="off"
          maxLength={200}
          className={cn('col-span-2', item && 'sm:col-span-1')}
          {...register(`${name}.reason`)}
        />
      </div>
      {remove}
    </div>
  )
}
