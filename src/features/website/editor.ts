import { useReducer, useState } from 'react'

import { toForm, toInput } from './model'
import type {
  BannerForm,
  BlockForm,
  Content,
  ContentForm,
  ContentInput,
  Edited,
  ItemForm,
} from './model'

/** Typing in one field within this time is one step to undo, in milliseconds. */
const ONE_STEP = 1200
/** But an undo never takes back more than this, also of an article that someone writes without a pause. */
const LONGEST_STEP = 6000
const MOST_STEPS = 100

/** What the API calls the blocks and their parts now, by the ids that they have here. 0: nothing yet. */
interface Ids {
  blocks: ReadonlyMap<number, number>
  banners: ReadonlyMap<number, number>
  items: ReadonlyMap<number, number>
}

interface History<T extends object> {
  /** What can be edited besides the blocks. */
  fields: ReadonlyArray<keyof T>
  /** As it was last read or saved. */
  record: Edited<T>
  ids: Ids
  saved: ContentForm<T>
  now: ContentForm<T>
  past: ReadonlyArray<ContentForm<T>>
  future: ReadonlyArray<ContentForm<T>>
  /** The field that was changed last, when, and since when. More of the same joins that step. */
  last?: { field: string; at: number; since: number }
}

type Action<T> =
  | {
      type: 'change'
      change: (page: ContentForm<T>) => ContentForm<T>
      field?: string
      at: number
    }
  | { type: 'undo' | 'redo' }
  | { type: 'open'; record: Edited<T> }
  | { type: 'saved'; record: Edited<T>; sent: ContentForm<T> }
  | { type: 'discarded'; record: Edited<T> }

export function open<T extends object>(
  record: Edited<T>,
  fields: ReadonlyArray<keyof T>,
): History<T> {
  const page = toForm(record, fields)
  const ids = idsOf(page.blocks, record.blocks)
  return { fields, record, ids, saved: page, now: page, past: [], future: [] }
}

/** `before` has the ones that an undo can bring back. */
const idsOf = (
  here: ReadonlyArray<BlockForm>,
  there: Content<unknown>['blocks'],
  before?: Ids,
): Ids => ({
  blocks: new Map([
    ...(before?.blocks ?? []),
    ...here.map(({ id }, index) => [id, there[index].id] as const),
  ]),
  banners: new Map([
    ...(before?.banners ?? []),
    ...here.flatMap(({ banners }, index) =>
      banners.map(({ id }, place) => [id, there[index].banners[place].id] as const),
    ),
  ]),
  items: new Map([
    ...(before?.items ?? []),
    ...here.flatMap(({ items }, index) =>
      items.map(({ id }, place) => [id, there[index].items[place].id] as const),
    ),
  ]),
})

/** What was saved, with the ids that it had here: the steps to undo know it by those. */
const withIdsOf = <T>(sent: ContentForm<T>, there: ContentForm<T>): ContentForm<T> => ({
  ...there,
  blocks: there.blocks.map((block, index) => ({
    ...block,
    id: sent.blocks[index].id,
    banners: block.banners.map((banner, place) => ({
      ...banner,
      id: sent.blocks[index].banners[place].id,
    })),
    items: block.items.map((item, place) => ({ ...item, id: sent.blocks[index].items[place].id })),
  })),
})

export const isSame = (one: unknown, other: unknown) =>
  one === other || JSON.stringify(one) === JSON.stringify(other)

const withoutIds = (value: unknown) =>
  JSON.stringify(value, (key, part: unknown) => (key === 'id' ? undefined : part))
/** The ids alone make no difference: publishing a draft gives new ones to its blocks. */
export const looksSame = (one: unknown, other: unknown) => withoutIds(one) === withoutIds(other)

export function step<T extends object>(history: History<T>, action: Action<T>): History<T> {
  const { fields, past, now, future, last } = history
  switch (action.type) {
    case 'change': {
      const { change, field, at } = action
      const next = change(now)
      if (isSame(next, now)) return history
      const joins =
        field !== undefined &&
        last?.field === field &&
        at - last.at < ONE_STEP &&
        at - last.since < LONGEST_STEP
      return {
        ...history,
        past: joins ? past : [...past, now].slice(-MOST_STEPS),
        now: next,
        future: [],
        last: field === undefined ? undefined : { field, at, since: joins ? last.since : at },
      }
    }
    case 'undo': {
      const before = past.at(-1)
      if (!before) return history
      const rest = past.slice(0, -1)
      return { ...history, past: rest, now: before, future: [now, ...future], last: undefined }
    }
    case 'redo': {
      const next = future.at(0)
      if (!next) return history
      const rest = future.slice(1)
      return { ...history, past: [...past, now], now: next, future: rest, last: undefined }
    }
    case 'open': {
      const { record } = action
      // The same once more is no reason to forget the steps.
      return isSame(record, history.record) && isSame(now, history.saved)
        ? { ...history, record }
        : open(record, fields)
    }
    case 'saved': {
      const { record, sent } = action
      // What was changed while it was being saved stays.
      const later = Object.entries(now).filter(([field, value]) => value !== sent[field as keyof T])
      // Someone else changed the parts that weren't sent. An undo would take that back too.
      const others = [...fields, 'blocks' as const].some(
        (field) =>
          isSame(sent[field], history.saved[field]) &&
          !looksSame(record[field], history.record[field]),
      )
      if (others) {
        const fresh = open(record, fields)
        return { ...fresh, now: { ...fresh.now, ...Object.fromEntries(later) } }
      }
      const saved = withIdsOf(sent, toForm(record, fields))
      return {
        ...history,
        record,
        ids: idsOf(sent.blocks, record.blocks, history.ids),
        saved,
        now: { ...saved, ...Object.fromEntries(later) },
        last: undefined,
      }
    }
    case 'discarded': {
      const fresh = open(action.record, fields)
      const ids = idsOf(fresh.now.blocks, action.record.blocks, history.ids)
      return { ...fresh, ids, past: [...past, now] }
    }
  }
}

/** The fields that differ from what is saved, with the ids of the API. */
export function changesOf<T extends object>({
  fields,
  saved,
  now,
  ids,
}: Pick<History<T>, 'fields' | 'saved' | 'now' | 'ids'>): Partial<ContentInput<T>> {
  const input = toInput<T>(now)
  // One of an older version has the id from then. The API takes it for a new one if it's gone.
  const idIn = (known: ReadonlyMap<number, number>, id: number) => known.get(id) ?? Math.max(id, 0)
  const changes: Partial<ContentInput<T>> = {
    ...input,
    blocks: input.blocks.map((block) => ({
      ...block,
      id: idIn(ids.blocks, block.id),
      banners: block.banners.map((banner) => ({ ...banner, id: idIn(ids.banners, banner.id) })),
      items: block.items.map((item) => ({ ...item, id: idIn(ids.items, item.id) })),
    })),
  }
  for (const field of [...fields, 'blocks' as const]) {
    if (isSame(now[field], saved[field])) delete changes[field]
  }
  return changes
}

/** Everything that was there when it was opened, for the API to compare. */
export const seenOf = <T extends object>({
  fields,
  record,
}: Pick<History<T>, 'fields' | 'record'>) =>
  Object.fromEntries([...fields, 'blocks' as const].map((field) => [field, record[field]]))

/** Changes to the blocks, on whichever page they are. `field` is what someone types in. */
export interface BlockEditor {
  setBlocks: (blocks: (now: Array<BlockForm>) => Array<BlockForm>) => void
  setBlock: (id: number, changes: Partial<BlockForm>, field?: string) => void
  setBanner: (id: number, changes: Partial<BannerForm>, field?: string) => void
  /** A question or a review. */
  setItem: (id: number, changes: Partial<ItemForm>, field?: string) => void
}

/**
 * The page while it's edited, with every step to undo. Changes go by the id of a block, or of
 * a banner, question or review in it: an image can arrive after its banner was moved, or deleted.
 */
export function useWebsiteEditor<T extends object>(
  record: Edited<T>,
  fields: ReadonlyArray<keyof T>,
  /** What is being saved is known a moment before `onSaved`, which keeps the steps. */
  saving: boolean,
  /** What someone hadn't saved yet when the page changed under them. */
  carried?: ContentForm<T>,
) {
  const [history, send] = useReducer(step<T>, null, () => {
    const fresh = open(record, fields)
    return carried ? step(fresh, { type: 'change', change: () => carried, at: 0 }) : fresh
  })
  const { now, saved, past, future } = history
  const dirty = !isSame(now, saved)
  // Not the one in the history: that is newer for a moment, right after it was saved.
  const [known, setKnown] = useState(record)
  // Someone else saved something. With changes of one's own, the API says so when they are saved.
  if (record !== known && !dirty && !saving) {
    setKnown(record)
    send({ type: 'open', record })
  }

  const change = (change: (page: ContentForm<T>) => ContentForm<T>, field?: string) =>
    send({ type: 'change', change, field, at: Date.now() })
  const setBlocks = (blocks: (now: Array<BlockForm>) => Array<BlockForm>, field?: string) =>
    change((page) => ({ ...page, blocks: blocks(page.blocks) }), field)
  const blockEditor: BlockEditor = {
    setBlocks: (blocks) => setBlocks(blocks),
    setBlock: (id, changes, field) =>
      setBlocks(
        (all) => all.map((one) => (one.id === id ? { ...one, ...changes } : one)),
        field && `${id} ${field}`,
      ),
    setBanner: (id, changes, field) =>
      setBlocks(
        (all) =>
          all.map((block) =>
            block.banners.some((one) => one.id === id)
              ? {
                  ...block,
                  banners: block.banners.map((one) =>
                    one.id === id ? { ...one, ...changes } : one,
                  ),
                }
              : block,
          ),
        field && `${id} ${field}`,
      ),
    setItem: (id, changes, field) =>
      setBlocks(
        (all) =>
          all.map((block) =>
            block.items.some((one) => one.id === id)
              ? {
                  ...block,
                  items: block.items.map((one) => (one.id === id ? { ...one, ...changes } : one)),
                }
              : block,
          ),
        field && `${id} ${field}`,
      ),
  }

  return {
    page: now,
    history,
    dirty,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undo: () => send({ type: 'undo' }),
    redo: () => send({ type: 'redo' }),
    open: (record: Edited<T>) => send({ type: 'open', record }),
    onSaved: (record: Edited<T>, sent: ContentForm<T>) => send({ type: 'saved', record, sent }),
    onDiscarded: (record: Edited<T>) => send({ type: 'discarded', record }),
    restore: (version: ContentForm<T>) => change(() => version),
    /** Changes what isn't in a block. */
    set: (changes: Partial<T>, field?: string) =>
      change((page) => ({ ...page, ...changes }), field),
    ...blockEditor,
  }
}
