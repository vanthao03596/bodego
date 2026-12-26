import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Link, useNavigate } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { useId, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

import { cn } from '../../../../lib/utils'

export interface ColumnDatum {
  key: string
  /** Full label, used in the tooltip and table. */
  label: string
  /** Short label for the x-axis. */
  axisLabel: string
  value: number
  /** The same point of the period before. */
  previous: number
  /** What's behind the value. Clicking the column opens it. */
  link: Pick<LinkProps, 'to' | 'search'>
}

interface ColumnChartProps {
  /** Names the chart, e.g. "Doanh thu theo ngày". Used for the accessible name and table caption. */
  title: string
  /** The legend: what the columns and the line stand for. */
  series: { value: string; previous: string }
  /** What one column is, e.g. "Ngày". Heads the table's first column. */
  pointLabel: string
  data: ReadonlyArray<ColumnDatum>
  formatValue: (value: number) => string
  formatTick: (value: number) => string
}

const MAX_INTERVALS = 4

/** Rounds a raw tick interval up to 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(raw: number) {
  if (raw <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const nice =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10
  return nice * magnitude
}

function percent(value: number, max: number) {
  return `${(value / max) * 100}%`
}

/**
 * Columns for a period and a gray line for the one before. Columns are capped at
 * 24px with a 4px rounded data end and a 2px gap; each full-height slot is the
 * hover target. A click opens what's behind a column; on a touch screen the first
 * tap shows its value and the second opens it. The chart is keyboard-readable
 * (arrow keys, Enter) and every value and link is also in the table view.
 */
export function ColumnChart({
  title,
  series,
  pointLabel,
  data,
  formatValue,
  formatTick,
}: ColumnChartProps) {
  const navigate = useNavigate()
  const tapped = useRef<number | null>(null)
  const [active, setActive] = useState<number | null>(null)
  const readoutId = useId()

  const max = Math.max(0, ...data.flatMap((datum) => [datum.value, datum.previous]))
  const step = niceStep(max / MAX_INTERVALS)
  // End the axis at the first tick at or above the tallest column.
  const intervals = Math.max(1, Math.ceil(max / step))
  const top = step * intervals
  const ticks = Array.from({ length: intervals + 1 }, (_, index) => index * step)
  const labelEvery = Math.max(1, Math.ceil(data.length / 6))
  const line = data.map(({ previous }, index) => `${index + 0.5},${top - previous}`).join(' ')
  const activeDatum = active === null ? undefined : data[active]

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = data.length - 1
    const current = active ?? last
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
        next = current - 1
        break
      case 'ArrowRight':
        next = current + 1
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = last
        break
      case 'Enter':
        if (activeDatum) void navigate(activeDatum.link)
        return
      default:
        return
    }
    event.preventDefault()
    setActive(Math.min(last, Math.max(0, next)))
  }

  // Touching shows a value first, as there's no hovering; only a second tap on it opens the link.
  const onPointerUp = (event: PointerEvent, index: number) => {
    const opens = event.pointerType !== 'touch' || tapped.current === index
    tapped.current = index
    if (opens && event.button === 0) void navigate(data[index].link)
  }

  return (
    <figure className="px-5 pt-3 pb-5">
      <figcaption className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-xs bg-chart" />
          {series.value}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-0.5 w-4 bg-chart-context" />
          {series.previous}
        </span>
      </figcaption>
      <div className="flex h-56 gap-3">
        <div
          aria-hidden="true"
          className="relative w-12 shrink-0 text-right text-xs text-gray-500 tabular-nums dark:text-gray-400"
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: percent(tick, top) }}
            >
              {formatTick(tick)}
            </span>
          ))}
        </div>

        {/* One tab stop for the whole chart; the arrow keys move between its columns. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <div
          role="group"
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          aria-label={`${title}. Dùng phím mũi tên để đọc từng giá trị, Enter để xem đơn hàng.`}
          aria-describedby={readoutId}
          onKeyDown={onKeyDown}
          onFocus={() => setActive((current) => current ?? data.length - 1)}
          onBlur={() => setActive(null)}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch') setActive(null)
          }}
          className="relative min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
        >
          {ticks.map((tick) => (
            <div
              key={tick}
              aria-hidden="true"
              className="absolute inset-x-0 border-t border-gray-200 dark:border-gray-800"
              style={{ bottom: percent(tick, top) }}
            />
          ))}

          <div aria-hidden="true" className="absolute inset-0 flex items-end gap-0.5">
            {data.map((datum, index) => (
              <div
                key={datum.key}
                onPointerEnter={() => setActive(index)}
                onPointerUp={(event) => onPointerUp(event, index)}
                className="flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center"
              >
                <div
                  data-active={active === index || undefined}
                  className="w-full max-w-6 rounded-t bg-chart transition-[filter] data-active:brightness-125"
                  style={{
                    height: percent(datum.value, top),
                    minHeight: datum.value > 0 ? 2 : 0,
                  }}
                />
              </div>
            ))}
          </div>

          <svg
            aria-hidden="true"
            viewBox={`0 0 ${data.length} ${top}`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
          >
            {/* An outline in the card's color keeps the line apart from the columns behind it. */}
            {['stroke-white stroke-5 dark:stroke-gray-900', 'stroke-chart-context stroke-2'].map(
              (stroke) => (
                <polyline
                  key={stroke}
                  points={line}
                  fill="none"
                  className={stroke}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ),
            )}
          </svg>

          {activeDatum && active !== null && (
            <div
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute z-10 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md dark:border-gray-700 dark:bg-gray-800',
                (active + 0.5) / data.length < 0.2
                  ? 'translate-x-0'
                  : (active + 0.5) / data.length > 0.8
                    ? '-translate-x-full'
                    : '-translate-x-1/2',
              )}
              style={{
                left: percent(active + 0.5, data.length),
                bottom: `calc(${percent(Math.max(activeDatum.value, activeDatum.previous), top)} + 8px)`,
              }}
            >
              <div className="text-sm font-semibold text-gray-900 tabular-nums dark:text-gray-100">
                {formatValue(activeDatum.value)}
              </div>
              <div className="text-gray-500 dark:text-gray-400">{activeDatum.label}</div>
              <div className="mt-1 text-gray-500 tabular-nums dark:text-gray-400">
                {series.previous}: {formatValue(activeDatum.previous)}
              </div>
            </div>
          )}
        </div>
      </div>

      <div
        aria-hidden="true"
        className="relative mt-2 ml-15 h-4 text-xs text-gray-500 dark:text-gray-400"
      >
        {data.map((datum, index) =>
          index % labelEvery === 0 ? (
            <span
              key={datum.key}
              className="absolute -translate-x-1/2 whitespace-nowrap"
              style={{ left: percent(index + 0.5, data.length) }}
            >
              {datum.axisLabel}
            </span>
          ) : null,
        )}
      </div>

      <p id={readoutId} aria-live="polite" className="sr-only">
        {activeDatum
          ? `${activeDatum.label}: ${formatValue(activeDatum.value)}. ${series.previous}: ${formatValue(activeDatum.previous)}`
          : ''}
      </p>

      <Collapsible className="mt-3">
        <CollapsibleTrigger>Xem dạng bảng</CollapsibleTrigger>
        <CollapsiblePanel className="mt-1 max-h-64 overflow-auto rounded-md border border-gray-200 dark:border-gray-800">
          <table className="w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-gray-50 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {pointLabel}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {series.value}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {series.previous}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {data.map((datum) => (
                <tr key={datum.key}>
                  <td className="px-3 py-1.5">
                    <Link {...datum.link} className="hover:underline">
                      {datum.label}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {formatValue(datum.value)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {formatValue(datum.previous)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CollapsiblePanel>
      </Collapsible>
    </figure>
  )
}
