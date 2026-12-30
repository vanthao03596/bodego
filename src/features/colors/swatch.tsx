import { cn } from '../../lib/utils'
import type { Paint } from './api'

/** A dot in a color, or in two halves. The name beside it says what it is. */
export function Swatch({ color, className = 'size-4' }: { color: Paint; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-swatch={color.hex + (color.hex2 ?? '')}
      className={cn('inline-block shrink-0 rounded-full border border-input', className)}
      style={{
        background: color.hex2
          ? // Under the border too, where the gradient would start over.
            `linear-gradient(135deg, ${color.hex} 50%, ${color.hex2} 50%) border-box`
          : color.hex,
      }}
    />
  )
}
