interface BarProps {
  /** Says how wide it is. */
  className?: string
  /** Or a text like the one that is coming, for one that can take more than a line. */
  like?: string
}

/**
 * Stands in the place of a text that is on its way. The line around it stays as high as the text
 * makes it, so that nothing moves when the text arrives.
 */
export const Bar = ({ className = '', like }: BarProps) => (
  <span aria-hidden="true" className={`${like ? 'bar-lines' : 'bar'} ${className}`}>
    {like}
  </span>
)
