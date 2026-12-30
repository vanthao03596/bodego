import { createVirtualizer } from '@ui-sdk/core'
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { layOut } from './look'
import type { Look } from './look'

/** Around the images, in pixels: also what the classes of the list say. */
export const PADDING = 16

interface Shape {
  columns: number
  /** Of a row before it's measured. */
  height: number
  /** What scrolls away above the first row. */
  margin: number
}

function createRows({ columns, height, margin }: Shape) {
  let count = 0
  let focused = -1
  const virtual = createVirtualizer({
    count: () => count,
    estimate: () => height,
    scrollMargin: margin,
    overscan: 3,
    // The one with focus stays, or the keyboard would be nowhere after a scroll.
    keep: () => {
      const row = Math.floor(focused / columns)
      return row >= 0 && row < count ? [row] : []
    },
  })
  return {
    virtual,
    setCount(next: number) {
      count = next
      virtual.refresh()
    },
    /** Remembers which image has the focus. */
    setFocused(index: number) {
      focused = index
    },
  }
}

/** Lays the images out in rows, of which only those in view and a few around them get rendered. */
export function useRows(look: Look, total: number) {
  const scroller = useRef<HTMLDivElement>(null)
  /** Scrolls away above the images. */
  const header = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [margin, setMargin] = useState(0)
  useLayoutEffect(() => {
    const read = () => {
      setWidth(list.current!.clientWidth - 2 * PADDING)
      setMargin(list.current!.offsetTop + PADDING)
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(list.current!)
    observer.observe(header.current!)
    return () => observer.disconnect()
  }, [])

  const { columns, height } = layOut(look, width)
  const count = Math.ceil(total / columns)
  const board = useMemo(() => createRows({ columns, height, margin }), [columns, height, margin])
  const { virtual } = board
  useLayoutEffect(() => virtual.connect(scroller.current!), [virtual])
  useLayoutEffect(() => board.setCount(count), [board, count])

  return {
    scroller,
    header,
    list,
    columns,
    count,
    virtual,
    setFocused: (index: number) => board.setFocused(index),
    /** How many rows a page has. */
    perPage: () => Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / height)),
  }
}

export type Rows = ReturnType<typeof useRows>

/** The rows to render, for the one component that has to follow each step of a scroll. */
export function useShownRows({ virtual, count }: Rows) {
  const rows = useSyncExternalStore(
    (listener) => virtual.subscribe(listener),
    () => virtual.items(),
  )
  return rows.filter(({ index }) => index < count)
}

/** The pages of the API's list that those rows are on, counted from 1. */
export function useShownPages({ virtual, count, columns }: Rows, total: number, perPage: number) {
  // As text, which stays the same until other pages are needed.
  const pages = useSyncExternalStore(
    (listener) => virtual.subscribe(listener),
    () => {
      const found = new Set<number>()
      for (const { index } of virtual.items()) {
        if (index >= count) continue
        const from = index * columns
        found.add(Math.floor(from / perPage) + 1)
        found.add(Math.floor((Math.min(total, from + columns) - 1) / perPage) + 1)
      }
      return [...found].join()
    },
  )
  return pages ? pages.split(',').map(Number) : []
}
