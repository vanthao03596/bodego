/**
 * The orders of the list that was opened last, so that an order's page can go on
 * to the next one. An order that has been shipped since keeps its place.
 */
let queue: ReadonlyArray<number> = []

export function rememberQueue(ids: ReadonlyArray<number>) {
  queue = ids
}

export function neighbours(id: number): { previous?: number; next?: number } {
  const index = queue.indexOf(id)
  if (index < 0) return {}
  return { previous: index > 0 ? queue[index - 1] : undefined, next: queue[index + 1] }
}
