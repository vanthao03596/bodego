import type { ReactNode } from "react";

import type { BlockType } from "../page";

/** How a block is laid out, in a few shapes. */
export function BlockPicture({
  type,
  className,
}: {
  type: BlockType;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true" className={className}>
      <rect width="120" height="72" className="fill-muted" />
      {shapes[type]}
    </svg>
  );
}
const soft = "fill-border-strong";
const strong = "fill-muted-foreground";
const brand = "fill-primary";
const line = (x: number, y: number, width: number, look = soft, height = 3) => (
  <rect
    x={x}
    y={y}
    width={width}
    height={height}
    rx={height / 2}
    className={look}
  />
);
const card = (x: number, y: number, width: number, height: number) => (
  <g key={`${x} ${y}`}>
    <rect x={x} y={y} width={width} height={height} rx="2.5" className={soft} />
    {line(x, y + height + 3, width * 0.7, strong, 2)}
  </g>
);
const picture = (x: number, y: number, width: number, height: number) => (
  <>
    <rect x={x} y={y} width={width} height={height} rx="3" className={soft} />
    <path
      d={`M${x + width * 0.22} ${y + height * 0.7} l${width * 0.18} ${-height * 0.28} l${width * 0.14} ${height * 0.16} l${width * 0.1} ${-height * 0.12} l${width * 0.16} ${height * 0.24}z`}
      className="fill-surface"
    />
  </>
);
const shapes: Record<BlockType, ReactNode> = {
  banner: (
    <>
      <rect x="8" y="11" width="104" height="44" rx="4" className={soft} />
      {line(15, 29, 30, strong, 5)}
      {line(15, 37, 22, "fill-surface")}
      <rect x="15" y="43" width="18" height="7" rx="3.5" className={brand} />
      <path d="M62 49 l14 -20 l11 13 l7 -8 l12 15z" className="fill-surface" />
      <rect x="54" y="60" width="7" height="3" rx="1.5" className={brand} />
      <circle cx="66" cy="61.5" r="1.5" className={soft} />
    </>
  ),
  collection: (
    <>
      <rect
        x="8"
        y="11"
        width="104"
        height="50"
        rx="4"
        className="fill-surface"
      />
      {line(15, 36, 30, strong, 5)}
      {line(15, 44, 20)}
      <rect x="15" y="50" width="18" height="7" rx="3.5" className={brand} />
      <rect x="56" y="11" width="27" height="50" className={soft} />
      <path
        d="M85 11 h23 a4 4 0 0 1 4 4 v42 a4 4 0 0 1 -4 4 h-23z"
        className={soft}
      />
    </>
  ),
  categories: <>{[8, 35, 62, 89].map((x) => card(x, 20, 23, 25))}</>,
  products: (
    <>
      {line(8, 9, 28, strong, 4)}
      {[8, 35, 62, 89].map((x) => card(x, 18, 23, 17))}
      {[8, 35, 62, 89].map((x) => card(x, 44, 23, 17))}
    </>
  ),
  picture: (
    <>
      {picture(8, 14, 50, 44)}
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
  promises: (
    <>
      {[10, 46, 82].map((x) => (
        <g key={x}>
          <circle cx={x + 5} cy="33" r="5" className={brand} />
          {line(x + 13, 29, 16, strong)}
          {line(x + 13, 35, 13)}
        </g>
      ))}
    </>
  ),
};
