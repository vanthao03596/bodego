import { useSyncExternalStore } from 'react'

import { CloseIcon } from './icons'

/*
 * A minimal toast store for messages that don't belong to one part of a page,
 * like a background refresh that failed. Call `toast.error(message)` from
 * anywhere; `<Toaster />`, rendered once in the root route, shows them.
 */

interface ToastItem {
  id: number
  message: string
}

const DISMISS_AFTER_MS = 8000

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

export const toast = {
  error(message: string) {
    // Several queries failing together often produce the same message: show it once.
    if (items.some((item) => item.message === message)) return
    const id = nextId++
    items = [...items, { id, message }]
    emit()
    setTimeout(() => dismiss(id), DISMISS_AFTER_MS)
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
      {visible.map((item) => (
        <div
          key={item.id}
          className="pointer-events-auto flex items-start gap-3 rounded-lg border border-red-200 bg-white p-3 text-sm shadow-lg dark:border-red-900/70 dark:bg-gray-900"
        >
          <p className="flex-1 text-red-800 dark:text-red-300">{item.message}</p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismiss(item.id)}
            className="rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <CloseIcon className="size-3.5" />
          </button>
        </div>
      ))}
    </section>
  )
}
