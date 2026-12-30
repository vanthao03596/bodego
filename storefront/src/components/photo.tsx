import { useState } from 'react'

import { PhotoIcon } from './icons'

interface PhotoProps {
  id: string | null
  alt: string
  /** The photo that people see first, which shouldn't wait for the others. */
  first?: boolean
  /** Lies on top of another one, and appears softly once it has arrived. */
  fade?: boolean
  /** Only the middle square, for boxes of up to 40 pixels. */
  small?: boolean
}

/** A product photo that fills the box around it, or a quiet sign that there is none. */
export function Photo({ id, alt, first, fade = false, small }: PhotoProps) {
  const [broken, setBroken] = useState<string>()
  const [ready, setReady] = useState(!fade)
  if (!id || broken === id) {
    // Over another photo, that one is better than a sign.
    if (fade) return null
    return (
      <span className="@container flex size-full items-center justify-center text-ink opacity-25">
        <PhotoIcon width="clamp(1rem, 24cqw, 3rem)" height="auto" strokeWidth={1.2} />
      </span>
    )
  }
  return (
    <img
      src={`/images/${id}${small ? '?size=thumb' : ''}`}
      alt={alt}
      width={small ? 120 : 600}
      height={small ? 120 : 750}
      loading={first ? 'eager' : 'lazy'}
      fetchPriority={first ? 'high' : 'auto'}
      decoding="async"
      onLoad={() => setReady(true)}
      onError={() => setBroken(id)}
      className={`size-full object-cover transition-opacity duration-200 motion-reduce:transition-none ${fade ? 'bg-tile' : ''} ${ready ? '' : 'opacity-0'}`}
    />
  )
}

/**
 * A photo that can change. The new one goes on top of the ones before it, so that nobody sees an
 * empty tile while it is on its way.
 */
export function ChangingPhoto({ id, alt, first }: Omit<PhotoProps, 'fade' | 'small'>) {
  const [ids, setIds] = useState([id])
  if (ids.at(-1) !== id) setIds([...ids.filter((one) => one !== id), id])
  return ids.map((one) => (
    <div key={one} className="absolute inset-0">
      <Photo
        id={one}
        alt={one === id ? alt : ''}
        first={first || ids.length > 1}
        fade={ids.length > 1}
      />
    </div>
  ))
}
