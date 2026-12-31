import type { ReactNode } from 'react'

import type { BlockType } from '../../../features/website/model'

/** How a block is laid out, in a few shapes. */
export function BlockPicture({ type, className }: { type: BlockType; className?: string }) {
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true" className={className}>
      <rect width="120" height="72" className="fill-muted" />
      {shapes[type]}
    </svg>
  )
}

const soft = 'fill-border-strong'
const strong = 'fill-muted-foreground'
const brand = 'fill-primary'
const line = (x: number, y: number, width: number, look = soft, height = 3) => (
  <rect x={x} y={y} width={width} height={height} rx={height / 2} className={look} />
)
const card = (x: number, y: number, width: number, height: number) => (
  <g key={`${x} ${y}`}>
    <rect x={x} y={y} width={width} height={height} rx="2.5" className={soft} />
    {line(x, y + height + 3, width * 0.7, strong, 2)}
  </g>
)
const columns = [8, 35, 62, 89]

const shapes: Record<BlockType, ReactNode> = {
  banner: (
    <>
      <rect x="8" y="11" width="104" height="44" rx="4" className={soft} />
      {line(15, 29, 30, strong, 5)}
      {line(15, 37, 22, 'fill-surface')}
      <rect x="15" y="43" width="18" height="7" rx="3.5" className={brand} />
      <path d="M62 49 l14 -20 l11 13 l7 -8 l12 15z" className="fill-surface" />
      <rect x="54" y="60" width="7" height="3" rx="1.5" className={brand} />
      <circle cx="66" cy="61.5" r="1.5" className={soft} />
    </>
  ),
  collection: (
    <>
      <rect x="8" y="11" width="104" height="50" rx="4" className="fill-surface" />
      {line(15, 36, 30, strong, 5)}
      {line(15, 44, 20)}
      <rect x="15" y="50" width="18" height="7" rx="3.5" className={brand} />
      <rect x="56" y="11" width="27" height="50" className={soft} />
      <path d="M85 11 h23 a4 4 0 0 1 4 4 v42 a4 4 0 0 1 -4 4 h-23z" className={soft} />
    </>
  ),
  categories: columns.map((x) => card(x, 20, 23, 25)),
  products: (
    <>
      {line(8, 9, 28, strong, 4)}
      {columns.map((x) => card(x, 18, 23, 17))}
      {columns.map((x) => card(x, 44, 23, 17))}
    </>
  ),
  picture: (
    <>
      <rect x="8" y="14" width="50" height="44" rx="4" className={soft} />
      <path d="M14 52 l12 -18 l10 12 l6 -7 l11 13z" className="fill-surface" />
      {line(66, 25, 38, strong, 5)}
      {line(66, 35, 44)}
      {line(66, 41, 40)}
      {line(66, 47, 26)}
    </>
  ),
  text: (
    <>
      {line(36, 20, 48, strong, 5)}
      {line(24, 31, 72)}
      {line(28, 37, 64)}
      <rect x="49" y="46" width="22" height="8" rx="4" className={brand} />
    </>
  ),
  article: (
    <>
      {line(28, 9, 42, strong, 5)}
      {line(28, 19, 64)}
      {line(28, 25, 60)}
      <rect x="28" y="33" width="64" height="18" rx="3" className={soft} />
      <path d="M38 48 l8 -10 l7 7 l5 -4 l9 7z" className="fill-surface" />
      {line(28, 56, 64)}
      {line(28, 62, 40)}
    </>
  ),
  video: (
    <>
      <rect x="20" y="11" width="80" height="50" rx="4" className={soft} />
      <circle cx="60" cy="36" r="10" className={brand} />
      <path d="M57 31 l8 5 l-8 5z" className="fill-surface" />
    </>
  ),
  questions: (
    <>
      {line(28, 11, 40, strong, 5)}
      {[24, 37, 50].map((y) => (
        <g key={y}>
          {line(28, y, y === 37 ? 34 : 44, strong)}
          <path d={`M85 ${y} l3 3 l3 -3`} className="fill-none stroke-muted-foreground" />
          <rect x="28" y={y + 7} width="64" height="1" className={soft} />
        </g>
      ))}
    </>
  ),
  reviews: [8, 44, 80].map((x) => (
    <g key={x}>
      <rect x={x} y="15" width="32" height="42" rx="3" className="fill-surface" />
      {[0, 1, 2, 3, 4].map((star) => (
        <circle key={star} cx={x + 6 + star * 4.5} cy="22" r="1.5" className={brand} />
      ))}
      {line(x + 4, 28, 24)}
      {line(x + 4, 34, 20)}
      <circle cx={x + 7} cy="48" r="3" className={soft} />
      {line(x + 13, 47, 13, strong, 2)}
    </g>
  )),
  countdown: (
    <>
      <rect x="8" y="12" width="104" height="48" rx="4" className={brand} />
      {line(38, 20, 44, 'fill-surface', 4)}
      {[31, 46, 61, 76].map((x) => (
        <rect key={x} x={x} y="31" width="12" height="13" rx="2" className="fill-surface" />
      ))}
      {line(48, 50, 24, 'fill-surface', 4)}
    </>
  ),
  promises: [10, 46, 82].map((x) => (
    <g key={x}>
      <circle cx={x + 5} cy="33" r="5" className={brand} />
      {line(x + 13, 29, 16, strong)}
      {line(x + 13, 35, 13)}
    </g>
  )),
}
