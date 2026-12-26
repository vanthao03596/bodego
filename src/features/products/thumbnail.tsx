import { imageUrl } from './model'

/** A product's first image beside its name, or an empty square. The name says what it is. */
export function Thumbnail({ imageId }: { imageId: string | null }) {
  return imageId ? (
    <img
      src={imageUrl(imageId)}
      alt=""
      loading="lazy"
      className="size-10 shrink-0 self-start rounded border border-gray-200 object-cover dark:border-gray-800"
    />
  ) : (
    <span className="size-10 shrink-0 self-start rounded bg-gray-100 dark:bg-gray-800" />
  )
}
