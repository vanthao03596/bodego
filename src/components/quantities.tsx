import { Button } from './button'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { formatCount } from '../lib/format'
import { cn } from '../lib/utils'
import { Input } from './input'
import { NumberInput } from './number-input'
import { t } from '../lib/text'

interface QuantityRow {
  key: number
  label: string
  max: number
  /** What `ScanField` finds the row by. */
  sku?: string | null
}

type Scanned = { ok: true; message: string } | { ok: false; message: string }

/**
 * How many of each product, as text while typing. Starts with `initial` of each. With `over`
 * a row can go past its `max`, and `extra` says by how much they do.
 */
export function useQuantities(
  rows: ReadonlyArray<QuantityRow>,
  initial: 'all' | 'none',
  over = false,
) {
  const [texts, setTexts] = useState<Record<number, string>>({})
  /** Counting by scanning starts from nothing: what isn't scanned isn't there. */
  const [counting, setCounting] = useState(false)
  const of = (row: QuantityRow) =>
    texts[row.key] ?? (initial === 'all' && !counting ? String(row.max) : '0')
  const chosen = rows.map((row) => ({ row, quantity: Number(of(row) || '0') }))
  const fits = (row: QuantityRow, quantity: number) =>
    Number.isInteger(quantity) && quantity >= 0 && (over || quantity <= row.max)
  const valid = chosen.every(({ row, quantity }) => fits(row, quantity))

  return {
    rows,
    of,
    fits,
    valid,
    set: (key: number, text: string) => setTexts((prev) => ({ ...prev, [key]: text })),
    /** The rows with a quantity above zero, or none while something is wrong. */
    picked: valid ? chosen.filter(({ quantity }) => quantity > 0) : [],
    counting,
    total: rows.reduce((sum, { max }) => sum + max, 0),
    count: valid ? chosen.reduce((sum, { quantity }) => sum + quantity, 0) : 0,
    extra: valid
      ? chosen.reduce((sum, { row, quantity }) => sum + Math.max(0, quantity - row.max), 0)
      : 0,
    /** Counts one of the product with this SKU. */
    scan: (code: string): Scanned => {
      const matches = rows.filter(({ sku }) => sku?.trim().toLowerCase() === code.toLowerCase())
      if (matches.length === 0)
        return { ok: false, message: t('{code} không có trong danh sách.', { code }) }
      const countOf = (row: QuantityRow) => (counting ? Number(of(row)) || 0 : 0)
      const row =
        matches.find((match) => countOf(match) < match.max) ?? (over ? matches[0] : undefined)
      if (!row)
        return { ok: false, message: t('{label} đã đủ số lượng.', { label: matches[0].label }) }
      const next = countOf(row) + 1
      setTexts((prev) => ({ ...(counting && prev), [row.key]: String(next) }))
      setCounting(true)
      // Counted, but worth a look: it could be the same one twice.
      if (next > row.max) {
        return {
          ok: false,
          message: t('{label}: dư {count} món.', {
            label: row.label,
            count: formatCount(next - row.max),
          }),
        }
      }
      return {
        ok: true,
        message: `${row.label}: ${formatCount(next)}/${formatCount(row.max)}`,
      }
    },
    /** Back to everything at once. */
    stopCounting: () => {
      setCounting(false)
      setTexts({})
    },
  }
}

type Quantity = ReturnType<typeof useQuantities>

/** Whoever scans looks at the goods, not at the screen. */
function buzz() {
  navigator.vibrate?.(200)
  if (!('AudioContext' in window)) return
  const audio = new AudioContext()
  const tone = audio.createOscillator()
  tone.type = 'square'
  tone.frequency.value = 220
  tone.connect(audio.destination)
  tone.onended = () => void audio.close()
  tone.start()
  tone.stop(audio.currentTime + 0.25)
}

/** Whether what's typed belongs where the focus is. Letters are never a quantity. */
const belongs = (key: string, element: Element | null) =>
  element?.matches('[inputmode=numeric]') ? /\d/.test(key) : element?.matches('input, textarea')

/**
 * Counts products by their SKU. A barcode scanner types the code and presses Enter,
 * which works for a person with a keyboard too.
 */
export function ScanField({ quantities }: { quantities: Quantity }) {
  const input = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState('')
  const [last, setLast] = useState<Scanned | null>(null)
  const { counting, count, total } = quantities

  useEffect(() => {
    // A scanner types wherever the focus is. This keeps a scan after a press on a button.
    const catchKeys = (event: KeyboardEvent) => {
      if (event.key.length !== 1 || event.key === ' ') return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (!belongs(event.key, document.activeElement)) input.current?.focus()
    }
    document.addEventListener('keydown', catchKeys, true)
    return () => document.removeEventListener('keydown', catchKeys, true)
  }, [])

  if (!quantities.rows.some(({ sku }) => sku)) return null
  return (
    <div className="grid gap-2 rounded-md bg-muted p-3">
      <Field>
        <FieldLabel>{t('Quét mã SKU')}</FieldLabel>
        <Input
          ref={input}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t('Quét từng món, hoặc gõ SKU rồi nhấn Enter')}
          value={code}
          onValueChange={setCode}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault() // It doesn't submit the form.
            const text = event.currentTarget.value.trim()
            setCode('')
            if (!text) return
            const scanned = quantities.scan(text)
            setLast(scanned)
            if (!scanned.ok) buzz()
          }}
        />
      </Field>
      <div className="flex min-h-control-sm flex-wrap items-center justify-between gap-2 text-sm">
        <p
          role={last?.ok === false ? 'alert' : 'status'}
          className={cn('font-medium', last?.ok === false && 'text-danger')}
        >
          {last?.message}
        </p>
        {counting && (
          <span className="flex items-center gap-3 tabular-nums">
            {t('Đã đếm {count}/{total}', { count: formatCount(count), total: formatCount(total) })}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                quantities.stopCounting()
                setLast(null)
              }}
            >
              {t('Điền đủ tất cả')}
            </Button>
          </span>
        )}
      </div>
    </div>
  )
}

export function Quantities({
  quantities,
  children,
  footer,
}: {
  quantities: Quantity
  /** More fields for a row that's chosen. */
  children?: (row: QuantityRow) => ReactNode
  /** The same for every row, chosen or not. */
  footer?: (row: QuantityRow) => ReactNode
}) {
  return (
    <ul className="grid gap-3">
      {quantities.rows.map((row) => {
        const text = quantities.of(row)
        const quantity = Number(text || '0')
        const wrong = !quantities.fits(row, quantity)
        const full = quantities.counting && quantity === row.max
        return (
          <li key={row.key} className="grid gap-2">
            <Field invalid={wrong} className="flex-row items-center justify-between gap-3">
              <FieldLabel className="min-w-0 text-sm font-normal">{row.label}</FieldLabel>
              <span className="flex shrink-0 items-center gap-2 text-sm">
                <NumberInput
                  value={text}
                  onValueChange={(next) => quantities.set(row.key, next)}
                  onFocus={(event) => event.target.select()}
                  align="right"
                  className="w-16"
                />
                <span
                  className={cn(
                    'w-12',
                    full ? 'font-medium text-success' : 'text-muted-foreground',
                  )}
                >
                  / {formatCount(row.max)}
                  {full && ' ✓'}
                </span>
              </span>
            </Field>
            {!wrong && quantity > 0 && children?.(row)}
            {footer?.(row)}
          </li>
        )
      })}
    </ul>
  )
}
