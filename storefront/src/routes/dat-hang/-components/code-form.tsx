import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { useState } from 'react'

import { Button } from '../../../components/button'
import { useCart } from '../../../components/cart-provider'
import { CloseIcon } from '../../../components/icons'
import type { Cart } from '../../../lib/shop'
import { m } from '../../../paraglide/messages'

/**
 * Discount codes. Not a form of its own, since it can sit inside the order form: Enter here must
 * not place the order.
 */
export function CodeForm({ cart }: { cart: Cart }) {
  const { apply, drop } = useCart()
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string>()
  const use = async () => {
    if (!code.trim()) return setProblem(m.checkout_code_missing())
    const refusal = await apply(code)
    setProblem(refusal?.message)
    if (!refusal) setCode('')
  }
  return (
    <div className="flex flex-col gap-2.5">
      <Field invalid={problem !== undefined}>
        <FieldLabel>{m.checkout_code()}</FieldLabel>
        <div className="flex gap-2">
          <Input
            value={code}
            maxLength={100}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            onChange={(event) => {
              setCode(event.target.value)
              setProblem(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              void use()
            }}
            className="bg-background"
          />
          <Button type="button" look="outline" onClick={use} className="shrink-0">
            {m.checkout_use_code()}
          </Button>
        </div>
        <FieldError match>{problem}</FieldError>
      </Field>
      {cart.codes.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {cart.codes.map((one) => (
            <li key={one}>
              <button
                type="button"
                aria-label={m.checkout_drop_code({ code: one })}
                onClick={() => drop(one)}
                className="inline-flex h-11 pressable items-center gap-2 rounded-md bg-primary-subtle px-3 text-sm font-medium"
              >
                {one}
                <CloseIcon width={16} height={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
