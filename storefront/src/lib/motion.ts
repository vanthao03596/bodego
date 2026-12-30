/** How the page scrolls to something by itself: at once for people who asked for less motion. */
export const gently = (): ScrollBehavior =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
