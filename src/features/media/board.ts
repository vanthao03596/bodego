import {
  bindDrag,
  bindDragPreview,
  createAutoScroll,
  createChange,
  createLasso,
  createRovingFocus,
  createSelection,
  definePrimitive,
  dragThreshold,
  live,
  sourceOf,
} from '@ui-sdk/core'
import type { ChangeDetails, DragPreview, LassoDraft } from '@ui-sdk/core'

type SelectReason = 'item-press' | 'list-navigation' | 'lasso' | 'escape-key' | 'outside-press'

interface BoardOptions {
  /** The keys of the selected files. */
  value: Array<string>
  /** The keys of all files, on screen or not. Asked for when a press or a key needs it. */
  order: () => ReadonlyArray<string>
  /** What is loaded, by name, for agents. */
  items: () => Array<{ value: string; label: string }>
  /** How many are in a row. */
  columns: number
  /** How many rows are on screen, for Page Up and Page Down. */
  rows: () => number
  /** Scrolls to a file that isn't rendered. The focus follows once it is. */
  onReveal?: (key: string) => void
  onSelectAll?: () => void
  onValueChange?: (value: Array<string>, details: ChangeDetails<SelectReason>) => void
  /** Only one can be selected. */
  single?: boolean
  /** A press adds and removes, without a modifier key: for choosing files instead of managing them. */
  picking?: boolean
  /** Files can be dragged into folders. */
  movable?: boolean
  onOpen?: (key: string) => void
  onMove?: (keys: Array<string>, folder: string) => void
  selectedText: (count: number) => string
}

interface BoardState {
  value: Array<string>
  focused: string | null
  lasso: LassoDraft | null
  carried: Array<string>
  over: string | null
  single: boolean
}

const sets = new WeakMap<ReadonlyArray<string>, Set<string>>()
/** Thousands can be selected, and every file on screen asks. */
function isIn(value: ReadonlyArray<string>, key: string) {
  let set = sets.get(value)
  if (!set) sets.set(value, (set = new Set(value)))
  return set.has(key)
}

/** Where a key leads from the file at `at`, or nowhere. */
function step(event: KeyboardEvent, at: number, count: number, columns: number, rows: number) {
  const last = count - 1
  const below = (by: number) => {
    const to = at + by * columns
    // Past the end, the last row is as far as it goes.
    if (to > last) return Math.floor(at / columns) < Math.floor(last / columns) ? last : at
    return to < 0 ? at % columns : to
  }
  switch (event.key) {
    case 'ArrowLeft':
      return Math.max(0, at - 1)
    case 'ArrowRight':
      return Math.min(last, at + 1)
    case 'ArrowUp':
      return at < columns ? at : at - columns
    case 'ArrowDown':
      return below(1)
    case 'PageUp':
      return below(-rows)
    case 'PageDown':
      return below(rows)
    case 'Home':
      return 0
    case 'End':
      return last
    default:
      return undefined
  }
}

/** Files to select as on a desktop, and folders to drop them into. */
export const board = definePrimitive({
  name: 'media-board',
  options: {
    value: 'value',
    order: 'action',
    items: 'action',
    columns: 'number',
    rows: 'action',
    onReveal: 'callback',
    onSelectAll: 'callback',
    onValueChange: 'callback',
    single: 'boolean',
    picking: 'boolean',
    movable: 'boolean',
    onOpen: 'callback',
    onMove: 'callback',
    selectedText: 'action',
  },
  controlled: ['value'],
  state: (options: BoardOptions): BoardState => ({
    value: options.value,
    focused: null,
    lasso: null,
    carried: [],
    over: null,
    single: options.single ?? false,
  }),
  sync: (options) => ({ value: options.value, single: options.single ?? false }),
  live: ['lasso'],
  api: (context) => {
    const { store, options } = context
    const change = createChange(context)
    const roving = createRovingFocus<BoardState, { value: string }>(context, {
      slot: 'file',
      key: 'focused',
      move: (event, { from }) => {
        const { order, columns, rows } = options()
        const keys = order()
        const to = step(event, keys.indexOf(from.key), keys.length, columns, rows())
        return to === undefined ? undefined : keys[to]
      },
      reveal: (key) => options().onReveal?.(key),
    })
    const selection = createSelection(context, {
      key: 'value',
      set: (value, details) => change('value', value, details),
      order: () => options().order(),
      multiple: () => !options().single,
    })
    const lasso = createLasso(context, {
      slot: 'file',
      draft: 'lasso',
      selected: () => store.get().value,
      set: (value, details) => {
        const changed = change('value', value, details)
        // So that Delete and the arrows work right after.
        const last = roving.items().findLast(({ key }) => value.includes(key))
        if (last) roving.focus(last.key)
        return changed
      },
      message: (count) => options().selectedText(count),
    })
    let stop: (() => void) | undefined
    context.onDestroy(() => stop?.())

    return {
      roving,
      selection,
      lasso,
      open: (key: string) => options().onOpen?.(key),
      setValue: (value: Array<string>) => change('value', value, { reason: 'item-press' }),
      items: () => options().items(),
      clear: (event: Event) =>
        store.get().value.length > 0 && change('value', [], { reason: 'outside-press', event }),
      press(event: MouseEvent, key: string) {
        const details = { reason: 'item-press' as const, event }
        const { value, focused } = store.get()
        const onMark = event.target instanceof Element && event.target.closest('[data-mark]')
        if (event.shiftKey) selection.extend(key, { ...details, from: focused })
        else if (options().picking || onMark || event.metaKey || event.ctrlKey)
          selection.toggle(key, details)
        // A finger has no double click: it opens, and once something is selected it adds.
        else if (sourceOf(event) === 'touch') {
          if (value.length > 0) selection.toggle(key, details)
          else options().onOpen?.(key)
        } else selection.choose(key, details)
      },
      keydown(event: KeyboardEvent, el: HTMLElement, key: string) {
        if (event.key === ' ') {
          event.preventDefault()
          selection.toggle(key, { reason: 'item-press', event })
        } else if (event.key === 'Enter') {
          event.preventDefault()
          options().onOpen?.(key)
        } else if (event.key === 'Escape' && store.get().value.length > 0 && !options().picking) {
          event.stopPropagation()
          change('value', [], { reason: 'escape-key', event })
        } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
          event.preventDefault()
          if (!options().single) options().onSelectAll?.()
        } else {
          const moved = roving.keydown(event, el)
          if (moved?.shift)
            selection.extend(moved.key, {
              from: moved.from,
              reason: 'list-navigation',
              event,
            })
          else if (moved) selection.setAnchor(moved.key)
        }
      },
      /** Carries the file, or the whole selection when it's part of it. Fingers scroll instead. */
      grab(event: PointerEvent, el: HTMLElement, key: string) {
        if (!options().movable || event.button !== 0 || event.pointerType === 'touch') return
        stop?.()
        let preview: DragPreview | undefined
        const scroll = createAutoScroll({ ignore: () => preview?.el })
        const release = bindDrag(el, event, {
          threshold: dragThreshold,
          cancelOnEscape: true,
          onStart: (start) => {
            const { value } = store.get()
            const carried = value.includes(key) ? value : [key]
            const picture = el.querySelector<HTMLElement>('[data-picture]') ?? el
            const box = picture.getBoundingClientRect()
            preview = bindDragPreview(picture, { x: box.left - 10, y: box.top - 10 })
            preview.move(start.clientX, start.clientY)
            if (carried.length > 1)
              preview.el.setAttribute('data-drag-count', String(carried.length))
            store.set({ carried })
          },
          onMove: ({ x, y }) => {
            preview?.move(x, y)
            scroll.update(x, y)
            const folder = document
              .elementFromPoint(x, y)
              ?.closest<HTMLElement>('[data-slot="media-board-folder"]')
            store.set({ over: folder?.dataset.folder ?? null })
          },
          onEnd: (_end, canceled) => {
            const { carried, over } = store.get()
            stop?.()
            if (!canceled && over !== null && carried.length > 0) options().onMove?.(carried, over)
          },
        })
        stop = () => {
          release()
          scroll.stop()
          preview?.remove()
          store.set({ carried: [], over: null })
          stop = undefined
        }
      },
    }
  },
  slots: (slot) => ({
    root: slot({ role: 'group' }),
    /** The files, and the empty space around them to draw a rectangle from. */
    files: slot({
      role: 'listbox',
      focus: { none: 'The files take the focus.' },
      keys: { none: 'The files handle them.' },
      attrs: (state) => ({ 'aria-multiselectable': state.single ? undefined : 'true' }),
      on: {
        pointerdown: (event, { el, api }) => {
          if (event.target === el && event.pointerType !== 'touch') api.lasso.pointerdown(event, el)
        },
        click: (event, { el, api }) => {
          if (event.target === el && !event.shiftKey) api.clear(event)
        },
      },
    }),
    lasso: slot({
      attrs: () => ({ 'aria-hidden': 'true' }),
      live: live((state, { api }) => ({ style: api.lasso.style(state) })),
    }),
    file: slot<{ value: string }>({
      role: 'option',
      focus: 'roving',
      press: { none: 'A click also says which keys were held.' },
      props: { value: 'string' },
      attrs: (state, part) => ({
        'aria-selected': String(isIn(state.value, part.key)),
        tabindex: part.api.roving.tabIndex(state, part),
        'data-selected': isIn(state.value, part.key) ? '' : undefined,
        'data-selecting': state.value.length > 0 ? '' : undefined,
        'data-carried': state.carried.includes(part.key) ? '' : undefined,
      }),
      live: live((state, { key, api }) => ({
        'data-lassoed': api.lasso.touches(state, key) ? '' : undefined,
      })),
      on: {
        click: (event, { api, key }) => api.press(event, key),
        dblclick: (event, { api, key }) => {
          if (!(event.target instanceof Element && event.target.closest('[data-mark]')))
            api.open(key)
        },
        keydown: (event, { el, api, key }) => api.keydown(event, el!, key),
        pointerdown: (event, { el, api, key }) => api.grab(event, el!, key),
      },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
    /** Takes files that are dropped on it. */
    folder: slot<{ id?: string; value: string }>({
      props: { id: 'string', value: 'string' },
      attrs: (state, { props }) => ({
        'data-folder': props.value,
        'data-over': state.over === props.value ? '' : undefined,
      }),
    }),
  }),
  agent: { actions: ['setValue', 'open'], closed: true, items: (api) => api.items() },
})
