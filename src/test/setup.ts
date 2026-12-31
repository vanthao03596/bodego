import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

import { toast } from '@ui-sdk/react/toast'

declare global {
  var __UI_SDK_STRICT__: boolean | undefined
}
// ui-sdk's development warnings, such as a control without a name, fail the test.
globalThis.__UI_SDK_STRICT__ = true

configure({
  // How long `findBy…` and `waitFor` keep looking. The default of 1 second is too short on a busy machine.
  asyncUtilTimeout: 10_000,
  // ui-sdk reads messages out from a hidden element, which keeps each for seven seconds: a test
  // that looks for a text would find it twice, or still find it after it's gone from the page.
  defaultIgnore: 'script, style, [data-ui-sdk-announcer]',
})

afterEach(() => {
  cleanup()
  toast.dismiss() // They belong to the page, not to one rendered app.
})

// jsdom has no layout, so it can't scroll. The router's scroll restoration calls this.
window.scrollTo = () => {}

// What else ui-sdk's parts need that jsdom lacks. Assigned over the partial versions it has.
HTMLElement.prototype.showPopover = () => {}
HTMLElement.prototype.hidePopover = () => {}
Element.prototype.getAnimations = () => []
Element.prototype.scrollIntoView = () => {}
Element.prototype.scrollTo = () => {}
Element.prototype.checkVisibility = () => true
Element.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
document.elementFromPoint = () => null
document.elementsFromPoint = () => []
globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
document.head.append(
  Object.assign(document.createElement('style'), {
    textContent: '[popover] { display: block !important }',
  }),
)
