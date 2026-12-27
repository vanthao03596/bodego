import { useLayoutEffect, useRef, useState } from 'react'

/** The same functions on every render, which call the newest ones: for rows in `memo`. */
export function useLatest<T extends Record<string, (...args: Array<never>) => unknown>>(now: T): T {
  const latest = useRef(now)
  useLayoutEffect(() => {
    latest.current = now
  })
  const [stable] = useState(
    () =>
      Object.fromEntries(
        Object.keys(now).map((name) => [
          name,
          (...args: Array<never>) => latest.current[name](...args),
        ]),
      ) as T,
  )
  return stable
}
