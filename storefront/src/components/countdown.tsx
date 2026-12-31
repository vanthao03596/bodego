import { useCallback, useSyncExternalStore } from 'react'

import type { Block } from '../lib/shop'
import { useDates } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { panel } from './banners'
import { Action } from './words'

const inSeconds = (end: number) => Math.max(0, Math.ceil((end - Date.now()) / 1000))

/** How long it is until then. The page starts with what the API said, so that it's the same on the server. */
function useSecondsLeft({ endsAt, secondsLeft }: Block) {
  const end = Date.parse(endsAt ?? '')
  const everySecond = useCallback(
    (onChange: () => void) => {
      let timer: ReturnType<typeof setTimeout>
      const wait = () => {
        // Always right after the number changes, also when the last one was late.
        const next = (end - Date.now()) % 1000
        if (end > Date.now()) timer = setTimeout(tick, next + 5)
      }
      const tick = () => {
        onChange()
        wait()
      }
      wait()
      return () => clearTimeout(timer)
    },
    [end],
  )
  return useSyncExternalStore(
    everySecond,
    () => inSeconds(end),
    () => secondsLeft,
  )
}

/** The time until a sale ends. Then it's gone. */
export function Countdown({ block }: { block: Block }) {
  const { title, body, endsAt } = block
  const left = useSecondsLeft(block)
  const { formatMoment } = useDates()
  if (endsAt === null || left <= 0) return null
  const days = Math.floor(left / 86_400)
  const parts = [
    ...(days > 0 ? [{ unit: m.countdown_days(), value: days }] : []),
    { unit: m.countdown_hours(), value: Math.floor(left / 3600) % 24 },
    { unit: m.countdown_minutes(), value: Math.floor(left / 60) % 60 },
    { unit: m.countdown_seconds(), value: left % 60 },
  ]
  return (
    <section
      className={`${panel} flex flex-col items-center gap-4 overflow-hidden rounded-lg on-brand bg-(image:--band-image) bg-cover bg-center px-4 py-8 text-center md:gap-6 md:p-12`}
    >
      {title && (
        <h2 className="heading max-w-[60rem] text-[1.75rem] text-balance md:text-[2.5rem]">
          {title}
        </h2>
      )}
      {body && <p className="max-w-[40rem] whitespace-pre-line md:text-lg">{body}</p>}
      {/* It would stand still without scripts, and the moment below says it all. */}
      <noscript>
        <style>{'[role="timer"] { display: none !important }'}</style>
      </noscript>
      <div role="timer" aria-label={m.countdown_left()} className="flex gap-2 md:gap-4">
        {parts.map(({ unit, value }) => (
          <div
            key={unit}
            className="flex min-w-[clamp(3.25rem,17vw,4.25rem)] flex-col items-center rounded-md bg-background px-2 py-2.5 text-ink md:min-w-24 md:py-4"
          >
            <span className="heading text-[clamp(1.5rem,8vw,2rem)] leading-none whitespace-nowrap tabular-nums md:text-[3rem]">
              {String(value).padStart(2, '0')}
            </span>{' '}
            <span className="mt-1.5 text-sm">{unit}</span>
          </div>
        ))}
      </div>
      <p className="text-[0.9375rem]">
        <time dateTime={endsAt}>{m.countdown_ends({ moment: formatMoment(endsAt) })}</time>
      </p>
      <Action block={block} look="light" />
    </section>
  )
}
