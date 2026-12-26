import { Toast, ToastClose, ToastRegion, ToastTitle, toast as uiToast } from '@ui-sdk/react/toast'

import { AlertIcon, CheckIcon } from './icons'

/*
 * Messages that don't belong to one part of a page: a save that also left its
 * page, or a background refresh that failed. Call `toast.success(message)` or
 * `toast.error(message)` from anywhere; `<Toaster />`, rendered once in the root
 * route, shows them.
 */

// The message is the id, so the same one is never on screen twice.
export const toast = {
  success(message: string) {
    // The same thing done again is news again: it starts over.
    uiToast.success(message, { id: `success:${message}`, duration: 5000 })
  },
  error(message: string) {
    // Several queries failing together often produce the same message.
    uiToast.error(message, { id: `error:${message}`, duration: 8000 })
  },
}

export function Toaster() {
  return (
    <ToastRegion
      side="top"
      align="end"
      aria-label="Thông báo"
      className="mt-[calc(4rem+env(safe-area-inset-top))]"
    >
      {() => (
        <Toast className="flex-nowrap items-start gap-2.5 p-3 data-[type=error]:text-(--ui-destructive) data-[type=success]:text-green-800 dark:data-[type=success]:text-green-300">
          <CheckIcon className="mt-0.5 size-4 shrink-0 not-in-data-[type=success]:hidden" />
          <AlertIcon className="mt-0.5 size-4 shrink-0 not-in-data-[type=error]:hidden" />
          <ToastTitle className="min-w-0 flex-1 font-normal break-words" />
          <ToastClose aria-label="Đóng" className="-my-1 -mr-1" />
        </Toast>
      )}
    </ToastRegion>
  )
}
