import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

import { toast } from '@ui-sdk/react/toast'

declare global {
  var __UI_SDK_STRICT__: boolean | undefined
}
// ui-sdk's development warnings, such as a control without a name, fail the test.
globalThis.__UI_SDK_STRICT__ = true

// How long `findBy…` and `waitFor` keep looking. The default of 1 second is too short on a busy machine.
configure({ asyncUtilTimeout: 10_000 })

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
