import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { formatCount } from '../lib/format'

interface QuantityRow {
  key: number
  label: string
  max: number
}

/** How many of each product, as text while typing. Starts with `initial` of each. */
export function useQuantities(rows: ReadonlyArray<QuantityRow>, initial: 'all' | 'none') {
  const [texts, setTexts] = useState<Record<number, string>>({})
  const of = (row: QuantityRow) => texts[row.key] ?? (initial === 'all' ? String(row.max) : '0')
  const chosen = rows.map((row) => ({ row, quantity: Number(of(row) || '0') }))
  const valid = chosen.every(
    ({ row, quantity }) => Number.isInteger(quantity) && quantity >= 0 && quantity <= row.max,
  )
  return {
    rows,
    of,
    set: (key: number, text: string) => setTexts((prev) => ({ ...prev, [key]: text })),
    /** The rows with a quantity above zero, or none while something is wrong. */
    picked: valid ? chosen.filter(({ quantity }) => quantity > 0) : [],
  }
}

export function Quantities({
  quantities,
  children,
}: {
  quantities: ReturnType<typeof useQuantities>
  /** More fields for a row that's chosen. */
  children?: (row: QuantityRow) => ReactNode
}) {
  return (
    <ul className="grid gap-3">
      {quantities.rows.map((row) => {
        const text = quantities.of(row)
        const quantity = Number(text || '0')
        const wrong = !Number.isInteger(quantity) || quantity < 0 || quantity > row.max
        return (
          <li key={row.key} className="grid gap-2">
            <Field invalid={wrong} className="flex-row items-center justify-between gap-3">
              <FieldLabel className="min-w-0 text-sm font-normal">{row.label}</FieldLabel>
              <span className="flex shrink-0 items-center gap-2 text-sm">
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={text}
                  onValueChange={(next) => quantities.set(row.key, next)}
                  onFocus={(event) => event.target.select()}
                  className="w-16 text-right"
                />
                <span className="w-12 text-(--ui-muted-foreground)">of {formatCount(row.max)}</span>
              </span>
            </Field>
            {!wrong && quantity > 0 && children?.(row)}
          </li>
        )
      })}
    </ul>
  )
}
