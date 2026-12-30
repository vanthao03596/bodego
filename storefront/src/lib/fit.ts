/**
 * How many things of these widths fit into a row. Unless all of them do, the row also has to hold
 * something that leads to the rest, `more` wide.
 */
export function howManyFit(widths: ReadonlyArray<number>, room: number, more: number) {
  if (widths.reduce((sum, width) => sum + width, 0) <= room) return widths.length
  let used = more
  let count = 0
  for (const width of widths) {
    used += width
    if (used > room) break
    count++
  }
  return count
}
