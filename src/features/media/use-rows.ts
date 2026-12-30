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

/** Tells which rows of images to render: those in view and a few around them. */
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
  const rows = useSyncExternalStore(
    (listener) => virtual.subscribe(listener),
    () => virtual.items(),
  )

  return {
    scroller,
    header,
    list,
    columns,
    virtual,
    rows: rows.filter(({ index }) => index < count),
    size: virtual.size(),
    setFocused: (index: number) => board.setFocused(index),
    /** How many rows a page has. */
    perPage: () => Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / height)),
  }
}
