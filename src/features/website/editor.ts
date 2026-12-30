import { useReducer } from 'react'

import { toWebsiteForm } from './model'
import type { BannerForm, BlockForm, WebsiteForm, WebsiteInput, WebsiteSettings } from './model'

/** Typing in one field within this time is one step to undo, in milliseconds. */
const ONE_STEP = 1200
const MOST_STEPS = 100

/** What the API calls the blocks and banners now, by the ids that they have here. */
interface Ids {
  blocks: ReadonlyMap<number, number>
  banners: ReadonlyMap<number, number>
}

interface History {
  /** The settings as they were last read or saved. */
  record: WebsiteSettings
  ids: Ids
  saved: WebsiteForm
  now: WebsiteForm
  past: ReadonlyArray<WebsiteForm>
  future: ReadonlyArray<WebsiteForm>
  /** The field that was changed last, and when. More of the same joins that step. */
  last?: { field: string; at: number }
}

type Action =
  | { type: 'change'; change: (page: WebsiteForm) => WebsiteForm; field?: string; at: number }
  | { type: 'undo' | 'redo' }
  | { type: 'open'; record: WebsiteSettings }
  | { type: 'saved'; record: WebsiteSettings; sent: WebsiteForm }

export function open(record: WebsiteSettings): History {
  const page = toWebsiteForm(record)
  return { record, ids: idsOf(page, page), saved: page, now: page, past: [], future: [] }
}

const idsOf = (here: WebsiteForm, there: WebsiteForm): Ids => ({
  blocks: new Map(here.blocks.map(({ id }, index) => [id, there.blocks[index].id])),
  banners: new Map(
    here.blocks.flatMap(({ banners }, index) =>
      banners.map(({ id }, place) => [id, there.blocks[index].banners[place].id]),
    ),
  ),
})

/** What was saved, with the ids that it had here: the steps to undo know it by those. */
const withIdsOf = (sent: WebsiteForm, there: WebsiteForm): WebsiteForm => ({
  ...there,
  blocks: there.blocks.map((block, index) => ({
    ...block,
    id: sent.blocks[index].id,
    banners: block.banners.map((banner, place) => ({
      ...banner,
      id: sent.blocks[index].banners[place].id,
    })),
  })),
})

export const isSame = (one: unknown, other: unknown) =>
  one === other || JSON.stringify(one) === JSON.stringify(other)

export function step(history: History, action: Action): History {
  const { past, now, future, last } = history
  switch (action.type) {
    case 'change': {
      const { change, field, at } = action
      const next = change(now)
      if (isSame(next, now)) return history
      const joins = field !== undefined && last?.field === field && at - last.at < ONE_STEP
      return {
        ...history,
        past: joins ? past : [...past, now].slice(-MOST_STEPS),
        now: next,
        future: [],
        last: field === undefined ? undefined : { field, at },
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
        : open(record)
    }
    case 'saved': {
      const { record, sent } = action
      const page = toWebsiteForm(record)
      const saved = withIdsOf(sent, page)
      // What was changed while it was being saved stays.
      const kept = Object.entries(now).filter(
        ([field, value]) => value !== sent[field as keyof WebsiteForm],
      )
      return {
        ...history,
        record,
        ids: idsOf(sent, page),
        saved,
        now: { ...saved, ...Object.fromEntries(kept) },
        last: undefined,
      }
    }
  }
}

/** The fields that differ from what is saved, with the ids of the API. One that it doesn't have is 0. */
export function changesOf(
  { saved, now, ids }: Pick<History, 'saved' | 'now' | 'ids'>,
  input: WebsiteInput,
) {
  const changes: Partial<WebsiteInput> = {
    ...input,
    blocks: input.blocks.map((block) => ({
      ...block,
      id: ids.blocks.get(block.id) ?? 0,
      banners: block.banners.map((banner) => ({
        ...banner,
        id: (ids.blocks.has(block.id) && ids.banners.get(banner.id)) || 0,
      })),
    })),
  }
  for (const field of Object.keys(changes) as Array<keyof WebsiteInput>) {
    if (isSame(now[field], saved[field])) delete changes[field]
  }
  return changes
}

/**
 * The page while it's edited, with every step to undo. Changes go by the id of a block or banner:
 * an image can arrive after its banner was moved, or deleted.
 */
export function useWebsiteEditor(settings: WebsiteSettings) {
  const [history, send] = useReducer(step, settings, open)
  const { now, saved, past, future } = history
  const dirty = !isSame(now, saved)
  // Someone else saved something. With changes of one's own, the API says so when they are saved.
  if (settings !== history.record && !dirty) send({ type: 'open', record: settings })

  const change = (change: (page: WebsiteForm) => WebsiteForm, field?: string) =>
    send({ type: 'change', change, field, at: Date.now() })
  const setBlocks = (blocks: (now: Array<BlockForm>) => Array<BlockForm>, field?: string) =>
    change((page) => ({ ...page, blocks: blocks(page.blocks) }), field)
  const editBlock = (id: number, edit: (block: BlockForm) => BlockForm, field?: string) =>
    setBlocks((all) => all.map((one) => (one.id === id ? edit(one) : one)), field)

  return {
    page: now,
    history,
    dirty,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undo: () => send({ type: 'undo' }),
    redo: () => send({ type: 'redo' }),
    open: (record: WebsiteSettings) => send({ type: 'open', record }),
    onSaved: (record: WebsiteSettings, sent: WebsiteForm) => send({ type: 'saved', record, sent }),
    setLook: (look: Partial<Omit<WebsiteForm, 'blocks'>>, field?: string) =>
      change((page) => ({ ...page, ...look }), field),
    setBlocks,
    /** `field` is what someone types in. */
    setBlock: (id: number, changes: Partial<BlockForm>, field?: string) =>
      editBlock(id, (block) => ({ ...block, ...changes }), field && `${id} ${field}`),
    setBanner: (id: number, changes: Partial<BannerForm>, field?: string) =>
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
  }
}
export type WebsiteEditor = ReturnType<typeof useWebsiteEditor>
