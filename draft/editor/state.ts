import { useReducer } from "react";

import { newBlock, newId } from "../sample";
import type { Block, BlockType, Page } from "../page";

/** Typing in one field within this long is one step to undo, in milliseconds. */
const ONE_STEP = 1200;
const MOST_STEPS = 100;

interface History {
  past: Array<Page>;
  now: Page;
  future: Array<Page>;
  saved: Page;
  /** What was changed last, and when: more of the same joins it. */
  last?: { what: string; at: number };
}
type Action =
  | { type: "change"; page: Page; what?: string; at: number }
  | { type: "undo" | "redo" | "save" | "reset" };

function step(history: History, action: Action): History {
  const { past, now, future, last } = history;
  switch (action.type) {
    case "change": {
      const { page, what, at } = action;
      const same =
        what !== undefined && last?.what === what && at - last.at < ONE_STEP;
      return {
        ...history,
        past: same ? past : [...past, now].slice(-MOST_STEPS),
        now: page,
        future: [],
        last: what === undefined ? undefined : { what, at },
      };
    }
    case "undo": {
      const before = past.at(-1);
      if (!before) return history;
      return {
        ...history,
        past: past.slice(0, -1),
        now: before,
        future: [now, ...future],
        last: undefined,
      };
    }
    case "redo": {
      const next = future.at(0);
      if (!next) return history;
      return {
        ...history,
        past: [...past, now],
        now: next,
        future: future.slice(1),
        last: undefined,
      };
    }
    case "save":
      return { ...history, saved: now, last: undefined };
    case "reset":
      return {
        ...history,
        past: [...past, now],
        now: history.saved,
        future: [],
        last: undefined,
      };
  }
}

export function usePage(first: Page) {
  const [history, send] = useReducer(step, {
    past: [],
    now: first,
    future: [],
    saved: first,
  });
  const { now, past, future, saved } = history;
  const change = (page: Page, what?: string) =>
    send({ type: "change", page, what, at: Date.now() });
  const setBlocks = (blocks: Array<Block>, what?: string) =>
    change({ ...now, blocks }, what);
  return {
    page: now,
    saved,
    dirty: now !== saved && JSON.stringify(now) !== JSON.stringify(saved),
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undo: () => send({ type: "undo" }),
    redo: () => send({ type: "redo" }),
    save: () => send({ type: "save" }),
    reset: () => send({ type: "reset" }),
    setLook: (look: Page["look"], what?: string) =>
      change({ ...now, look }, what),
    setBlocks,
    setSettings: (id: string, settings: Block["settings"], what?: string) =>
      setBlocks(
        now.blocks.map((one) =>
          one.id === id ? ({ ...one, settings } as Block) : one,
        ),
        what && `${id} ${what}`,
      ),
    toggle: (id: string) =>
      setBlocks(
        now.blocks.map((one) =>
          one.id === id ? { ...one, visible: !one.visible } : one,
        ),
      ),
    insert(type: BlockType, index: number) {
      const block = newBlock(type);
      setBlocks(now.blocks.toSpliced(index, 0, block));
      return block.id;
    },
    copy(id: string) {
      const index = now.blocks.findIndex((one) => one.id === id);
      const block = { ...structuredClone(now.blocks[index]), id: newId() };
      setBlocks(now.blocks.toSpliced(index + 1, 0, block));
      return block.id;
    },
    remove: (id: string) =>
      setBlocks(now.blocks.filter((one) => one.id !== id)),
  };
}
export type PageEditor = ReturnType<typeof usePage>;
