import { useEffect, useState } from 'react'

/** `value` as it was when it last stayed the same for `delay` ms. Pass text or numbers, not new objects. */
export function useDebounced<T extends string | number | null>(value: T, delay = 400) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
