/** A seeded PRNG (mulberry32), so every reload produces the same mock data. */
export function createRandom(seed: number) {
  let state = seed

  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    /** A float in [0, 1). */
    next,
    /** An integer in [min, max]. */
    between: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: ReadonlyArray<T>): T => items[Math.floor(next() * items.length)],
    /** Picks a value with probability proportional to its weight. */
    weighted: <T>(options: ReadonlyArray<readonly [T, number]>): T => {
      const total = options.reduce((sum, [, weight]) => sum + weight, 0)
      let roll = next() * total
      for (const [value, weight] of options) {
        roll -= weight
        if (roll < 0) return value
      }
      return options[options.length - 1][0]
    },
  }
}
