import { notFound, useMatches } from '@tanstack/react-router'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** The page has the whole screen to itself, without the menu. */
    wholeScreen?: boolean
  }
}

/** Whether the page on screen is one that has it to itself. */
export const useWholeScreen = () =>
  useMatches({ select: (matches) => matches.some(({ staticData }) => staticData.wholeScreen) })

/**
 * The `params` of a route with a numeric record id. Anything that isn't a positive integer
 * can't be one, so `/users/abc` renders the route's not-found boundary instead of reaching
 * the loader.
 */
export function idParam<TName extends string>(name: TName) {
  return {
    parse: (params: Record<TName, string>) => {
      if (!/^[1-9]\d{0,14}$/.test(params[name])) throw notFound()
      return { [name]: Number(params[name]) } as Record<TName, number>
    },
    stringify: (params: Record<TName, number>) =>
      ({ [name]: String(params[name]) }) as Record<TName, string>,
  }
}

/**
 * The post-login `redirect` search param is user-controlled. Only same-origin
 * paths are honoured, so the login page can't be used to send people off-site.
 */
export function safeRedirectPath(value: string | undefined): string | undefined {
  if (!value || !value.startsWith('/')) return undefined
  // Browsers drop tabs and newlines from URLs and read `\` as `/`, so either can
  // hide a `//`. No path the app builds contains them.
  // oxlint-disable-next-line no-control-regex -- finding them is the point
  if (value.startsWith('//') || /[\x00-\x1f\x7f\\]/.test(value)) return undefined
  // Signing in must not lead back here, or straight to signing out.
  if (/^\/(login|logout)\/?([?#]|$)/.test(value)) return undefined
  return value
}
