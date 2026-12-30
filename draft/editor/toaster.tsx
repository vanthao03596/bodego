import {
  Toast,
  ToastClose,
  ToastRegion,
  ToastTitle,
  toast as uiToast,
} from "@ui-sdk/react/toast";

import { AlertIcon, CheckIcon } from "../../src/components/icons";

/** One at a time: a new one replaces what is no longer true. */
export const toast = {
  success: (message: string) =>
    uiToast.success(message, { id: "editor", duration: 4000 }),
  error: (message: string) =>
    uiToast.error(message, { id: "editor", duration: 6000 }),
};

/** The panel's messages, at the bottom: at the top they'd cover the block's own buttons. */
export function Toaster() {
  return (
    <ToastRegion
      side="bottom"
      align="center"
      aria-label="Thông báo"
      className="max-md:mb-16"
    >
      {() => (
        <Toast className="flex-nowrap items-start gap-2.5 p-3 data-[type=error]:text-danger data-[type=success]:text-success">
          <CheckIcon className="mt-0.5 size-4 shrink-0 not-in-data-[type=success]:hidden" />
          <AlertIcon className="mt-0.5 size-4 shrink-0 not-in-data-[type=error]:hidden" />
          <ToastTitle className="min-w-0 flex-1 font-normal break-words" />
          <ToastClose aria-label="Đóng" className="-my-1 -mr-1" />
        </Toast>
      )}
    </ToastRegion>
  );
}
