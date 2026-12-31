import { parseUrl } from '../../lib/url'

/**
 * A video on a site that the website can play it from. The panel and the website both go by this:
 * the API only keeps the address.
 */
export interface Video {
  site: 'YouTube' | 'Vimeo' | 'TikTok'
  /** Where people watch it there. */
  url: string
  /** What plays it in a frame, right away. */
  player: string
  /** Higher than it's wide, like a phone. */
  tall: boolean
  /** Its own pictures, the sharpest first. Not every video has that one. */
  stills: Array<string>
}

const youtube = (id: string, tall: boolean): Video => ({
  site: 'YouTube',
  url: `https://www.youtube.com/${tall ? 'shorts/' : 'watch?v='}${id}`,
  // The one that sets no cookies until it plays.
  player: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`,
  tall,
  stills: ['maxresdefault', 'hqdefault'].map((size) => `https://i.ytimg.com/vi/${id}/${size}.jpg`),
})

/** `hash` opens one that isn't in the search. */
const vimeo = (id: string, hash?: string | null): Video => ({
  site: 'Vimeo',
  url: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`,
  player: `https://player.vimeo.com/video/${id}?${hash ? `h=${hash}&` : ''}autoplay=1&dnt=1`,
  tall: false,
  stills: [],
})

const tiktok = (id: string, user = '@'): Video => ({
  site: 'TikTok',
  url: `https://www.tiktok.com/${user}/video/${id}`,
  player: `https://www.tiktok.com/player/v1/${id}?autoplay=1&rel=0`,
  tall: true,
  stills: [],
})

/** The first address in what someone pasted, which can also be the code for a website of their own. */
function addressIn(text: string) {
  const found = /https?:\/\/[^\s"'<>]+/i.exec(text)?.[0] ?? `https://${text.trim()}`
  return parseUrl(found.replaceAll('&amp;', '&'))
}
const hostOf = ({ hostname }: URL) => hostname.replace(/^(www|m|music)\./, '')

/** Nothing if it's no video, or one from elsewhere. */
export function videoOf(text: string): Video | undefined {
  const address = addressIn(text)
  if (!address) return undefined
  const { pathname: path, searchParams } = address
  switch (hostOf(address)) {
    case 'youtu.be': {
      const [, id] = /^\/([\w-]{11})\/?$/.exec(path) ?? []
      return id ? youtube(id, false) : undefined
    }
    case 'youtube.com':
    case 'youtube-nocookie.com': {
      const [, kind, inPath] = /^\/(shorts|embed|live|v)\/([\w-]{11})\/?$/.exec(path) ?? []
      const [id] = /^[\w-]{11}$/.exec(inPath ?? searchParams.get('v') ?? '') ?? []
      return id ? youtube(id, kind === 'shorts') : undefined
    }
    case 'vimeo.com':
    case 'player.vimeo.com': {
      const [, id, hash] = /\/(\d+)(?:\/([\da-f]+))?\/?$/.exec(path) ?? []
      return id ? vimeo(id, hash ?? /^[\da-f]+$/.exec(searchParams.get('h') ?? '')?.[0]) : undefined
    }
    case 'tiktok.com': {
      const [, user, id] = /^\/(@[\w.-]*)\/(?:video|photo)\/(\d+)\/?$/.exec(path) ?? []
      const [, alone] = /^\/(?:player\/v1|embed(?:\/v\d)?|v)\/(\d+)(?:\.html)?\/?$/.exec(path) ?? []
      return id || alone ? tiktok(id ?? alone, user) : undefined
    }
    default:
      return undefined
  }
}

/** What TikTok's app shares: only TikTok itself knows which video it means. */
export function isShortLink(text: string) {
  const address = addressIn(text)
  if (!address) return false
  const host = hostOf(address)
  return (
    host === 'vt.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    (host === 'tiktok.com' && address.pathname.startsWith('/t/'))
  )
}
