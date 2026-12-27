import { cn } from '../../lib/utils'
import { imageUrl } from './model'

/** A product's first image beside its name, or an empty square. The name says what it is. */
export function Thumbnail({ imageId, compact }: { imageId: string | null; compact?: boolean }) {
  // In a table the picture reaches into the padding, so rows stay as low as those with only text.
  const size = compact ? 'size-10 md:-my-1.5 md:size-8' : 'size-10'
  return imageId ? (
    <img
      src={`${imageUrl(imageId)}?size=thumb`}
      alt=""
      loading="lazy"
      className={cn('shrink-0 self-start rounded-sm border border-border object-cover', size)}
    />
  ) : (
    <span className={cn('shrink-0 self-start rounded-sm bg-muted', size)} />
  )
}
