import { ownPath } from './addresses'
import { imageOf } from './images'
import type { Block } from './shop'

/** An image that starts later isn't on the screen when the page opens. */
const AT_THE_TOP = 600

/** How the API writes these letters in an address. */
const letters: Record<string, string> = {
  '&amp;': '&',
  '&#39;': "'",
  '&#34;': '"',
  '&lt;': '<',
  '&gt;': '>',
}

/** Only for one whose size the page knows: the others would be shown as large as the file that the browser chooses. */
function choices(id: string) {
  const { srcSet, sizes } = imageOf(id, 'text')
  return `srcset="${srcSet}" sizes="${sizes}"`
}

/**
 * What staff wrote, for this website. Links to its pages lead to them in the reader's language, and a table that is
 * wider than the screen moves sideways by itself.
 */
export const textHtml = (html: string, site: string) =>
  html
    .replaceAll('<table>', '<div class="table-box"><table>')
    .replaceAll('</table>', '</table></div>')
    .replaceAll(/<a href="([^"]+)" rel="nofollow"/g, (tag, href: string) => {
      const path = ownPath(
        href.replaceAll(/&[#\w]+;/g, (letter) => letters[letter] ?? letter),
        site,
      )
      return path === undefined ? tag : `<a href="${path.replaceAll('&', '&amp;')}"`
    })
    .replaceAll(
      /<img [^>]*width="[^>]*src="\/images\/([\da-f-]{36})"/g,
      (tag, id: string) => `${tag} ${choices(id)}`,
    )

/**
 * An article as its page shows it. The API has taken out everything unsafe, and always writes a tag the same way.
 */
export const articleHtml = (
  { html, images }: Pick<Block, 'html' | 'images'>,
  { site, first }: { site: string; first: boolean },
) =>
  textHtml(html ?? '', site).replaceAll(
    /<img src="\/images\/([\da-f-]{36})"/g,
    (tag, id: string, at: number) => {
      const size = images.find((image) => image.id === id)
      // While staff write, images are drawn again and again: these two would make them flicker.
      if (!size?.width || !size.height) return tag
      const waits = first && at < AT_THE_TOP ? '' : ' loading="lazy"'
      return `${tag} ${choices(id)} width="${size.width}" height="${size.height}" decoding="async"${waits}`
    },
  )
