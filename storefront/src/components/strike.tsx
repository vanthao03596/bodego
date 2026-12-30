/** A line across what is sold out. */
export const Strike = ({ className }: { className: string }) => (
  <span
    aria-hidden="true"
    className={`absolute bg-[linear-gradient(to_top_right,transparent_calc(50%-1px),var(--ui-input)_calc(50%-1px),var(--ui-input)_calc(50%+1px),transparent_calc(50%+1px))] ${className}`}
  />
)
