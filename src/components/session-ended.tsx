import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@ui-sdk/react/alert-dialog'
import { useEffect } from 'react'

import { auth } from '../lib/auth/auth'
import { m } from '../lib/text'
import { Button } from './button'
import { ButtonAnchor } from './links'

/**
 * Over a page with unsaved work whose session is over. It goes away by itself once the same
 * person is signed in again, in any tab.
 */
export function SessionEnded({ name }: { name: string }) {
  // The other tab usually says so itself. This is for when that got lost.
  useEffect(() => {
    window.addEventListener('focus', auth.refresh)
    return () => window.removeEventListener('focus', auth.refresh)
  }, [])

  return (
    <AlertDialog open onOpenChange={(_open, details) => details.cancel()}>
      <AlertDialogBackdrop />
      <AlertDialogContent container={document.body}>
        <AlertDialogTitle>{m.session_ended()}</AlertDialogTitle>
        <AlertDialogDescription>{m.session_ended_unsaved({ name })}</AlertDialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={auth.giveUp}>{m.discard_changes()}</Button>
          {/* With `opener`, the other tab may close itself when it's done. */}
          <ButtonAnchor
            variant="primary"
            href={auth.loginUrl('/signed-in')}
            target="_blank"
            rel="opener"
          >
            {m.session_ended_sign_in()}
          </ButtonAnchor>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
