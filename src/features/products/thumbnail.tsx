import { imageUrl } from './model'

/** A product's first image beside its name, or an empty square. The name says what it is. */
export function Thumbnail({ imageId }: { imageId: string | null }) {
  return imageId ? (
    <img
      src={imageUrl(imageId)}
      alt=""
      loading="lazy"
      className="size-10 shrink-0 self-start rounded-sm border border-border object-cover"
    />
  ) : (
    <span className="size-10 shrink-0 self-start rounded-sm bg-muted" />
  )
}
