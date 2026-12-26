import { useId, useState } from 'react'
import type { ReactNode } from 'react'

import { formatCount } from '../lib/format'
import { cn } from '../lib/utils'
import { inputStyles } from './styles'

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
  const id = useId()
  return (
    <ul className="grid gap-3">
      {quantities.rows.map((row) => {
        const text = quantities.of(row)
        const quantity = Number(text || '0')
        const wrong = !Number.isInteger(quantity) || quantity < 0 || quantity > row.max
        return (
          <li key={row.key} className="grid gap-2">
            <div className="flex items-center justify-between gap-3 text-sm">
              <label htmlFor={`${id}-${row.key}`} className="min-w-0">
                {row.label}
              </label>
              <span className="flex shrink-0 items-center gap-2">
                <input
                  id={`${id}-${row.key}`}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-invalid={wrong || undefined}
                  value={text}
                  onChange={(event) => quantities.set(row.key, event.target.value)}
                  onFocus={(event) => event.target.select()}
                  className={cn(inputStyles, 'w-16 text-right aria-invalid:border-red-500')}
                />
                <span className="w-12 text-gray-500 dark:text-gray-400">
                  of {formatCount(row.max)}
                </span>
              </span>
            </div>
            {!wrong && quantity > 0 && children?.(row)}
          </li>
        )
      })}
    </ul>
  )
}
