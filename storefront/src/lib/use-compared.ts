import { useSyncExternalStore } from 'react'
import { z } from 'zod'

import { MOST } from './compare'

/** A product that the customer chose to compare. */
const chosenSchema = z.object({
  handle: z.string(),
  title: z.string(),
  imageId: z.string().nullable(),
})
export type Chosen = z.infer<typeof chosenSchema>

/** In the browser only: nobody needs it on another device, and no server has to know. */
const KEY = 'so-sanh'
const none: ReadonlyArray<Chosen> = []
let known: { text: string | null; chosen: ReadonlyArray<Chosen> } = { text: null, chosen: none }
const listeners = new Set<() => void>()

function read() {
  let text = known.text
  try {
    text = localStorage.getItem(KEY)
  } catch {
    // Storage is turned off: it lasts until the page is closed.
  }
  if (text !== known.text) known = { text, chosen: parse(text) }
  return known.chosen
}

function parse(text: string | null) {
  try {
    return z
      .array(chosenSchema)
      .max(MOST)
      .parse(JSON.parse(text ?? '[]'))
  } catch {
    return none
  }
}

function write(chosen: ReadonlyArray<Chosen>) {
  const text = JSON.stringify(chosen)
  known = { text, chosen }
  try {
    localStorage.setItem(KEY, text)
  } catch {
    // As above.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // Another tab changed it.
  addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    removeEventListener('storage', listener)
  }
}

/** The products to compare. On the server, and until the page has started, there are none. */
export function useCompared() {
  const chosen = useSyncExternalStore(subscribe, read, () => none)
  return { chosen, full: chosen.length >= MOST, setChosen: write }
}
