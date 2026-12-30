import { toast } from '../../components/toaster'
import { m } from '../../lib/text'
import { imageUrl } from '../products/model'

/** What can be done with images. */
export type Action =
  | 'show'
  | 'crop'
  | 'replace'
  | 'rename'
  | 'copy'
  | 'move'
  | 'download'
  | 'remove'

/** The address of the image itself, for a post or an email. */
export async function copyLink(id: string) {
  try {
    await navigator.clipboard.writeText(new URL(imageUrl(id), window.location.origin).href)
    toast.success(m.media_link_copied())
  } catch {
    toast.error(m.media_browser_wont_copy())
  }
}
