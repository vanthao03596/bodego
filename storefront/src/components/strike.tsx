interface StrikeProps {
  className: string
  /** Over a color or a photo, which can be anything: a dark line with light edges shows on all of them. */
  edged?: boolean
}

/** A line across what is sold out. */
export const Strike = ({ className, edged }: StrikeProps) => (
  <span
    aria-hidden="true"
    className={`absolute ${
      edged
        ? 'bg-[linear-gradient(to_top_right,transparent_calc(50%-2px),var(--ui-background)_calc(50%-2px)_calc(50%-0.75px),var(--ink)_calc(50%-0.75px)_calc(50%+0.75px),var(--ui-background)_calc(50%+0.75px)_calc(50%+2px),transparent_calc(50%+2px))]'
        : 'bg-[linear-gradient(to_top_right,transparent_calc(50%-1px),var(--ui-input)_calc(50%-1px)_calc(50%+1px),transparent_calc(50%+1px))]'
    } ${className}`}
  />
)
