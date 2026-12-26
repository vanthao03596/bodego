import { useSyncExternalStore } from 'react'

// Tailwind's `max-md`, where the app shell drops the sidebar too.
const query = () => window.matchMedia?.('(width < 48rem)')

function subscribe(onChange: () => void) {
  const media = query()
  media?.addEventListener('change', onChange)
  return () => media?.removeEventListener('change', onChange)
}

/** For what a phone gets other markup for. Looks alone belong in `max-md:` classes. */
export const useIsPhone = () => useSyncExternalStore(subscribe, () => query()?.matches ?? false)
