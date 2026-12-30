import { Toast, ToastClose, ToastRegion, ToastTitle, toast as uiToast } from '@ui-sdk/react/toast'

import { AlertIcon, CheckIcon } from './icons'
import { m } from '../lib/text'

/*
 * Messages that don't belong to one part of a page: a save that also left its
 * page, or a background refresh that failed. Call `toast.success(message)` or
 * `toast.error(message)` from anywhere; `<Toaster />`, rendered once in the root
 * route, shows them.
 */

// The message is the id, so the same one is never on screen twice. `about` is one too: the last
// message about something takes the place of the ones before.
export const toast = {
  success(message: string, about?: string) {
    // The same thing done again is news again: it starts over.
    uiToast.success(message, { id: about ?? `success:${message}`, duration: 5000 })
  },
  error(message: string, about?: string) {
    // Several queries failing together often produce the same message.
    uiToast.error(message, { id: about ?? `error:${message}`, duration: 8000 })
  },
  /** Takes back the message about something, once it's no longer true. */
  dismiss(about: string) {
    uiToast.dismiss(about)
  },
}

/** `atBottom` is for a page that fills the screen and has its buttons at the top. */
export function Toaster({ atBottom = false }: { atBottom?: boolean }) {
  return (
    <ToastRegion
      side={atBottom ? 'bottom' : 'top'}
      align={atBottom ? 'center' : 'end'}
      aria-label={m.notifications()}
      className={
        atBottom
          ? 'max-md:mb-[calc(3.5rem+env(safe-area-inset-bottom))]'
          : 'mt-[calc(4rem+env(safe-area-inset-top))]'
      }
    >
      {() => (
        <Toast className="flex-nowrap items-start gap-2.5 p-3 data-[type=error]:text-danger data-[type=success]:text-success">
          <CheckIcon className="mt-0.5 size-4 shrink-0 not-in-data-[type=success]:hidden" />
          <AlertIcon className="mt-0.5 size-4 shrink-0 not-in-data-[type=error]:hidden" />
          <ToastTitle className="min-w-0 flex-1 font-normal break-words" />
          <ToastClose aria-label={m.close()} className="-my-1 -mr-1" />
        </Toast>
      )}
    </ToastRegion>
  )
}
