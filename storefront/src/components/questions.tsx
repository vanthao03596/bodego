import type { Block } from '../lib/shop'
import { articleColumn } from './article'
import { Bar } from './bar'
import { ChevronIcon } from './icons'

interface QuestionsProps {
  block: Block
  /** The one that is open from the start, counted from 1. */
  open?: number
}

/** Questions that open to their answers, also without scripts. */
export function Questions({ block: { title, items }, open }: QuestionsProps) {
  return (
    <section className={articleColumn}>
      {title && (
        <h2 className="heading mb-3 text-[1.75rem] text-balance md:mb-5 md:text-[2.125rem]">
          {title}
        </h2>
      )}
      <div className="divide-y divide-border border-y border-border">
        {items
          ? items.map((item, index) => (
              // The order only changes when the page loads again.
              <details key={index} open={index + 1 === open} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[1.0625rem] font-medium wrap-anywhere md:text-lg [&::-webkit-details-marker]:hidden">
                  {item.title}
                  <ChevronIcon
                    width={20}
                    height={20}
                    className="shrink-0 transition-[rotate] duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <p className="max-w-[42rem] pb-5 wrap-anywhere whitespace-pre-line">{item.body}</p>
              </details>
            ))
          : ['w-3/5', 'w-1/2', 'w-2/3'].map((width) => (
              <p key={width} className="flex min-h-14 items-center">
                <Bar className={width} />
              </p>
            ))}
      </div>
    </section>
  )
}
