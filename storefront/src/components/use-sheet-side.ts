import { useSyncExternalStore } from 'react'

const wide = '(min-width: 48rem)'

function subscribe(onChange: () => void) {
  const query = matchMedia(wide)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Panels come from the bottom on phones, within reach of the thumb, and from the side elsewhere. */
export const useSheetSide = (side: 'left' | 'right') =>
  useSyncExternalStore(
    subscribe,
    () => (matchMedia(wide).matches ? side : 'bottom'),
    () => side,
  )
