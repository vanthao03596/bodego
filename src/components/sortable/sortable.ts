import { createChange, createReorder, definePrimitive } from '@ui-sdk/core'
import type { ChangeDetails, ReorderDraft, ReorderMessage, ReorderOrientation } from '@ui-sdk/core'
import { t } from '../../lib/text'

type SortReason = 'drag' | 'move-key' | 'imperative'

export interface SortableOptions {
  /** The keys of the items, in order. */
  value: Array<string>
  onValueChange?: (value: Array<string>, details: ChangeDetails<SortReason>) => void
  orientation?: ReorderOrientation
  disabled?: boolean
  /** What screen readers call an item. */
  label: (key: string) => string
}

interface SortableState {
  value: Array<string>
  disabled: boolean
  moving: ReorderDraft | null
}

const say = ({ type, label, position, total }: ReorderMessage) => {
  const place = t('vị trí {position} trên {total}', { position, total })
  if (type === 'grab') {
    return t(
      'Đã nhấc {label}, {place}. Dùng phím mũi tên để chuyển, Space để đặt xuống, Escape để hủy.',
      { label, place },
    )
  }
  if (type === 'move') return `${label}, ${place}`
  return type === 'drop'
    ? t('Đã đặt {label}, {place}', { label, place })
    : t('Đã hủy, {label} về {place}', { label, place })
}

/** Items to put in order by dragging, or with the keyboard on their grip. */
export const sortable = definePrimitive({
  name: 'sortable',
  options: {
    value: 'value',
    onValueChange: 'callback',
    orientation: 'string',
    disabled: 'boolean',
    label: 'action',
  },
  controlled: ['value'],
  state: (options: SortableOptions): SortableState => ({
    value: options.value,
    disabled: options.disabled ?? false,
    moving: null,
  }),
  sync: (options) => ({ value: options.value, disabled: options.disabled ?? false }),
  api: (context) => {
    const change = createChange(context)
    return {
      reorder: createReorder<SortableState>(context, {
        slot: 'item',
        key: 'value',
        draft: 'moving',
        // The copy that's dragged also scrolls the page near its edges.
        preview: true,
        set: (value, details) => change('value', value, details),
        orientation: () => context.options().orientation ?? 'vertical',
        disabled: () => context.store.get().disabled,
        label: (key) => context.options().label(key),
        message: say,
      }),
    }
  },
  slots: (slot) => ({
    root: slot<object, { order: Array<string> }>({
      role: 'list',
      state: (state, { api }) => ({ order: api.reorder.order(state) }),
    }),
    item: slot<{ value: string }>({
      role: 'listitem',
      props: { value: 'string' },
      attrs: (state, { key, api }) => ({
        'data-moving': api.reorder.moving(state, key) ? '' : undefined,
      }),
      bind: (el, part) => part.api.reorder.bind(el, part),
    }),
    /** The button that picks its item up. */
    grip: slot<{ value?: string }>({
      props: { value: { kind: 'string', from: 'item', required: true } },
      attrs: (state, { key, api }) => ({
        type: 'button',
        'aria-pressed': String(api.reorder.moving(state, key)),
      }),
      on: {
        keydown: (event, { api, key }) => {
          api.reorder.keydown(event, key)
        },
        pointerdown: (event, { api, key }) => api.reorder.pointerdown(event, key),
      },
    }),
    /** More room for a mouse to drag by. A finger scrolls the page there. */
    area: slot<{ value?: string }>({
      props: { value: { kind: 'string', from: 'item', required: true } },
      on: {
        pointerdown: (event, { api, key }) => {
          if (event.pointerType !== 'touch') api.reorder.pointerdown(event, key)
        },
      },
    }),
  }),
  agent: { actions: [] },
})
