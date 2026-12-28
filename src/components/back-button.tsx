import { useCanGoBack, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { Button } from './button'
import { ArrowLeftIcon } from './icons'
import { t } from '../lib/text'

/**
 * Going back restores the exact list the user came from (filters, sort, page),
 * because all of it is in the URL. Opened from a shared link there's no history
 * to return to, so `fallback` (a link to the list) renders instead.
 */
export function BackButton({ fallback }: { fallback: ReactNode }) {
  const router = useRouter()
  const canGoBack = useCanGoBack()

  if (!canGoBack) return fallback
  return (
    <Button variant="ghost" size="sm" className="flush-l" onClick={() => router.history.back()}>
      <ArrowLeftIcon />
      {t('Quay lại')}
    </Button>
  )
}
