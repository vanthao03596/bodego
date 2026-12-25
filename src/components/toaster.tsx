import { useSyncExternalStore } from 'react'

import { cn } from '../lib/utils'
import { AlertIcon, CheckIcon, CloseIcon } from './icons'

/*
 * A minimal toast store for messages that don't belong to one part of a page:
 * a save that also left its page, or a background refresh that failed. Call
 * `toast.success(message)` or `toast.error(message)` from anywhere;
 * `<Toaster />`, rendered once in the root route, shows them.
 *
 * Don't show one while a modal dialog is open: the rest of the page is inert
 * then, so screen readers wouldn't announce it. Close the dialog first.
 */

type Tone = 'success' | 'error'

interface ToastItem {
  id: number
  tone: Tone
  message: string
}

const DISMISS_AFTER_MS: Record<Tone, number> = { success: 5000, error: 8000 }

let items: ReadonlyArray<ToastItem> = []
let nextId = 1
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function dismiss(id: number) {
  items = items.filter((item) => item.id !== id)
  emit()
}

function show(tone: Tone, message: string) {
  const id = nextId++
  items = [...items, { id, tone, message }]
  emit()
  setTimeout(() => dismiss(id), DISMISS_AFTER_MS[tone])
}

export const toast = {
  success(message: string) {
    // The same thing done again is news again: the new toast replaces the old one.
    items = items.filter((item) => item.message !== message)
    show('success', message)
  },
  error(message: string) {
    // Several queries failing together often produce the same message: show it once.
    if (items.some((item) => item.message === message)) return
    show('error', message)
  },
}

const toneStyles: Record<Tone, { box: string; text: string; Icon: typeof CheckIcon }> = {
  success: {
    box: 'border-green-200 dark:border-green-900/70',
    text: 'text-green-800 dark:text-green-300',
    Icon: CheckIcon,
  },
  error: {
    box: 'border-red-200 dark:border-red-900/70',
    text: 'text-red-800 dark:text-red-300',
    Icon: AlertIcon,
  },
}

export function Toaster() {
  const visible = useSyncExternalStore(subscribe, () => items)

  return (
    <section
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed top-16 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {visible.map(({ id, tone, message }) => {
        const { box, text, Icon } = toneStyles[tone]
        return (
          <div
            key={id}
            className={cn(
              'pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-white p-3 text-sm shadow-lg dark:bg-gray-900',
              box,
            )}
          >
            <Icon className={cn('mt-0.5 size-4 shrink-0', text)} />
            <p className={cn('min-w-0 flex-1 break-words', text)}>{message}</p>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(id)}
              className="rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              <CloseIcon className="size-3.5" />
            </button>
          </div>
        )
      })}
    </section>
  )
}
